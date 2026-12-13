import type { BrowserContext, ConsoleMessage, Page } from '@playwright/test';
import { test as base, expect } from '../helpers/fixtures.ts';

/** What a browser prints when the policy blocks something. Chromium and WebKit say "Refused to …", Firefox names the header. */
export const CSP_CONSOLE = /Content[- ]Security[- ]Policy|Refused to (load|apply|execute|connect|frame|create|run|display)|violates the following/i;
/** Chromium prints this for a Permissions-Policy token it does not know: the header would then not mean what it says. */
export const PERMISSIONS_CONSOLE = /Permissions[- ]Policy|Feature[- ]Policy|Unrecognized feature/i;

interface ViolationEvent { directive: string; blocked: string; source: string; sample: string }
type HostWindow = Window & { __axisCspViolation?: (v: ViolationEvent) => void };

/** Runs in every page before app code: forwards each `securitypolicyviolation` event to the test. */
function REPORT_VIOLATIONS() {
  document.addEventListener('securitypolicyviolation', (e) => {
    (window as HostWindow).__axisCspViolation?.({
      directive: e.effectiveDirective || e.violatedDirective,
      blocked: e.blockedURI,
      source: `${e.sourceFile ?? ''}:${e.lineNumber}`,
      sample: e.sample,
    });
  });
}

/**
 * Collects every sign that the policy blocked something: `securitypolicyviolation` events (kept
 * across reloads, they are sent to the test as they happen) and console messages of any level
 * that talk about the policy. A test that ends with one it did not announce fails.
 */
export class CspWatch {
  /** `event: <directive> <blocked URI> …` or `console.<level>: <text>`, in the order seen. */
  readonly seen: string[] = [];
  private expectSome = false;

  async install(context: BrowserContext, page: Page): Promise<void> {
    await context.exposeFunction('__axisCspViolation', (v: ViolationEvent) => {
      this.seen.push(`event: ${v.directive} blocked=${v.blocked || '(none)'} at ${v.source}${v.sample ? ` sample=${v.sample}` : ''}`);
    });
    await context.addInitScript(REPORT_VIOLATIONS);
    const onConsole = (m: ConsoleMessage) => {
      const text = m.text();
      if (CSP_CONSOLE.test(text) || PERMISSIONS_CONSOLE.test(text)) this.seen.push(`console.${m.type()}: ${text}`);
    };
    page.on('console', onConsole);
    context.on('page', (p) => { if (p !== page) p.on('console', onConsole); });
  }

  /** This test provokes violations on purpose and asserts on `seen` itself. */
  expected(): void { this.expectSome = true; }
  get mustBeClean(): boolean { return !this.expectSome; }
  events(directive: string): string[] { return this.seen.filter((s) => s.startsWith(`event: ${directive}`)); }
}

export const test = base.extend<{ csp: CspWatch }>({
  csp: [async ({ context, page }, use) => {
    const csp = new CspWatch();
    await csp.install(context, page);
    await use(csp);
    if (csp.mustBeClean) expect(csp.seen, 'Content-Security-Policy / Permissions-Policy violations').toEqual([]);
  }, { auto: true }],
});

export { expect };
