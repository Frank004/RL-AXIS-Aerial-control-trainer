// Dependency audit gate.  Usage: npm run audit
//
// Runs `npm audit --json` and fails on any high or critical advisory that has no unexpired
// entry in .github/audit-exceptions.json. With no exceptions it is as strict as
// `npm audit --audit-level=high`. It fails closed: if npm cannot reach the registry or the
// report is not the shape expected, the result is a failure, never a clean audit.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export interface AuditException {
  /** GitHub advisory id, e.g. GHSA-xxxx-xxxx-xxxx. */
  id: string;
  /** Person accountable for removing the exception. */
  owner: string;
  /** Last day the exception is valid, YYYY-MM-DD (UTC). */
  expires: string;
  /** Why the advisory does not apply, or why it cannot be fixed yet. */
  reason: string;
}

export interface AuditResult {
  ok: boolean;
  lines: string[];
}

const BLOCKING = new Set(['high', 'critical']);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Validates the exceptions file; any malformed entry is an error rather than being skipped. */
export function parseExceptions(raw: unknown): AuditException[] {
  if (!isRecord(raw) || !Array.isArray(raw.exceptions)) throw new Error('audit-exceptions.json must be { "exceptions": [...] }');
  return raw.exceptions.map((e: unknown, i: number) => {
    if (!isRecord(e)) throw new Error(`exception #${i} is not an object`);
    const ex = { id: text(e.id), owner: text(e.owner), expires: text(e.expires), reason: text(e.reason) };
    if (!/^GHSA(-[0-9a-z]{4}){3}$/.test(ex.id)) throw new Error(`exception #${i}: "id" must be a GHSA id`);
    if (!ex.owner) throw new Error(`exception ${ex.id}: "owner" is required`);
    if (!ex.reason) throw new Error(`exception ${ex.id}: "reason" is required`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ex.expires) || Number.isNaN(Date.parse(ex.expires))) throw new Error(`exception ${ex.id}: "expires" must be YYYY-MM-DD`);
    return ex;
  });
}

/** Decides the gate from an `npm audit --json` report. `today` is YYYY-MM-DD (UTC). */
export function evaluate(report: unknown, exceptions: AuditException[], today: string): AuditResult {
  if (!isRecord(report)) return { ok: false, lines: ['npm audit did not return a JSON object'] };
  if (report.error !== undefined) return { ok: false, lines: [`npm audit failed: ${JSON.stringify(report.error)}`] };
  const vulns = report.vulnerabilities;
  const counts = isRecord(report.metadata) ? report.metadata.vulnerabilities : undefined;
  if (!isRecord(vulns) || !isRecord(counts) || typeof counts.high !== 'number' || typeof counts.critical !== 'number') {
    return { ok: false, lines: ['npm audit report has an unexpected shape (no vulnerabilities/metadata)'] };
  }

  const lines: string[] = [];
  let blocked = 0, excepted = 0, flagged = 0;
  const seen = new Set<string>();
  for (const [name, v] of Object.entries(vulns)) {
    if (!isRecord(v)) return { ok: false, lines: [`unexpected entry for ${name}`] };
    if (BLOCKING.has(text(v.severity))) flagged++;
    for (const via of Array.isArray(v.via) ? v.via : []) {
      if (!isRecord(via) || !BLOCKING.has(text(via.severity))) continue; // strings point at another entry
      const id = /GHSA(-[0-9a-z]{4}){3}/.exec(text(via.url))?.[0] ?? '';
      const key = `${id}|${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const label = `${text(via.severity)} ${id || text(via.url) || '(no advisory id)'} in ${name}: ${text(via.title)}`;
      const ex = exceptions.find((e) => e.id === id);
      if (ex && ex.expires >= today) {
        excepted++;
        lines.push(`EXCEPTED ${label} (owner ${ex.owner}, expires ${ex.expires})`);
      } else {
        blocked++;
        lines.push(`BLOCKED  ${label}${ex ? ` (exception expired ${ex.expires}, owner ${ex.owner})` : ''}`);
      }
    }
  }
  // npm counted high/critical packages but none of them carried an advisory this script
  // could read: refuse to call that clean.
  if (counts.high + counts.critical !== flagged || (flagged > 0 && blocked + excepted === 0)) {
    return { ok: false, lines: [...lines, 'high/critical counts do not match the advisories found; treating as failure'] };
  }
  for (const e of exceptions) if (e.expires < today) lines.push(`STALE    exception ${e.id} expired ${e.expires} (owner ${e.owner}): remove it`);
  const stale = exceptions.some((e) => e.expires < today);
  lines.push(`${blocked} blocking, ${excepted} excepted high/critical advisories`);
  return { ok: blocked === 0 && !stale, lines };
}

if (import.meta.main) {
  const run = spawnSync('npm', ['audit', '--json'], { encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
  let result: AuditResult;
  try {
    if (run.error) throw run.error;
    const exceptions = parseExceptions(JSON.parse(readFileSync(new URL('../.github/audit-exceptions.json', import.meta.url), 'utf8')));
    result = evaluate(JSON.parse(run.stdout), exceptions, new Date().toISOString().slice(0, 10));
  } catch (err) {
    result = { ok: false, lines: [`audit could not be completed: ${err instanceof Error ? err.message : String(err)}`, run.stderr ?? ''] };
  }
  for (const line of result.lines) if (line) console.log(line);
  console.log(result.ok ? 'audit: OK' : 'audit: FAILED');
  process.exit(result.ok ? 0 : 1);
}
