import { test as base, expect, type ConsoleMessage, type Page } from '@playwright/test';
import { FakePad, GAMEPAD_INIT_SCRIPT } from './gamepad.ts';

type Pattern = RegExp | string;

/**
 * Fails the test when the page logs a console error or throws an uncaught exception that the
 * test did not announce beforehand with `allow()`.
 */
export class ConsoleGuard {
  private readonly allowed: Pattern[] = [];
  private readonly pending: Promise<void>[] = [];
  /** Errors nobody allowed. Checked when the test ends. */
  readonly unexpected: string[] = [];
  /** Errors that matched an allowed pattern, kept so a test can prove the provoked error did happen. */
  readonly expected: string[] = [];

  constructor(page: Page) {
    page.on('console', (m: ConsoleMessage) => {
      if (m.type() === 'error') this.pending.push(describe(m).then((text) => this.record(`console.error: ${text}`)));
    });
    page.on('pageerror', (e: Error) => this.record(`pageerror: ${e.name}: ${e.message}`));
  }

  /** Announce errors this test provokes on purpose. Anything else still fails it. */
  allow(...patterns: Pattern[]) { this.allowed.push(...patterns); }

  /** Wait until every error seen so far has been read from the page and sorted. */
  async settled(): Promise<void> {
    while (this.pending.length) await this.pending.shift();
  }

  private record(text: string) {
    const ok = this.allowed.some((p) => (typeof p === 'string' ? text.includes(p) : p.test(text)));
    (ok ? this.expected : this.unexpected).push(text);
  }
}

/**
 * The message as a person would read it. `ConsoleMessage.text()` prints a logged Error object as
 * "JSHandle@object" on Firefox, so the arguments are read in the page instead.
 */
async function describe(m: ConsoleMessage): Promise<string> {
  try {
    const parts = await Promise.all(m.args().map((arg) => arg.evaluate((v: unknown) => (v instanceof Error ? `${v.name}: ${v.message}` : String(v)))));
    if (parts.length) return parts.join(' ');
  } catch { /* the page is gone: fall back to the text the browser gave */ }
  return m.text();
}

/**
 * Keeps the suite silent in every browser: what the game sends to the speakers goes through a gain of nothing. The
 * game itself runs as always, its sounds loaded, mixed and played. (Only headless Chromium is muted by Playwright.)
 */
const SILENCE_INIT_SCRIPT = `(() => {
  const connect = AudioNode.prototype.connect, sinks = new WeakMap();
  AudioNode.prototype.connect = function (to, ...rest) {
    if (!(to instanceof AudioDestinationNode)) return connect.call(this, to, ...rest);
    let sink = sinks.get(to);
    if (!sink) {
      sink = to.context.createGain();
      sink.gain.value = 0;
      connect.call(sink, to);
      sinks.set(to, sink);
    }
    connect.call(this, sink);
    return to;
  };
})();`;

export const test = base.extend<{ guard: ConsoleGuard; pad: FakePad }>({
  guard: [async ({ page }, use) => {
    const guard = new ConsoleGuard(page);
    await use(guard);
    await guard.settled();
    expect(guard.unexpected, 'unexpected console errors or uncaught exceptions').toEqual([]);
  }, { auto: true }],

  /**
   * A fake controller. Nothing is plugged in until the test calls `pad.connect()`.
   * Installed for every test, used or not: a real controller plugged into the machine running
   * the suite is otherwise picked up by the app (seen with Firefox) and changes what it shows.
   */
  pad: [async ({ page }, use) => {
    await page.addInitScript(SILENCE_INIT_SCRIPT);
    await page.addInitScript(GAMEPAD_INIT_SCRIPT);
    await use(new FakePad(page));
  }, { auto: true }],
});

export { expect };
