/**
 * A readout for looking into a report on a device with no console (a phone). Off unless the address asks:
 * `?diag` writes in a corner the resolution the picture is drawn at, whether the lighter drawing is on,
 * the frame rate and the last changes with their time; `?diag=fixres` also keeps the resolution full, to
 * tell what the changing resolution does from what it does not, `?diag=nocells` leaves the Rings
 * scenery whole instead of cut into cells (rings-cells.ts), as it was before them, and `?diag=noshadows`
 * leaves out the shadows painted on the Gauntlet's floor. The readout also carries what the app notes for it
 * (`diagNote`: the depth buffer, how the fetch of Rings stands) and the page's last errors.
 */
/** What the address asks of the readout: null when it does not ask for it, '' for the readout alone. */
export function diagAsked(): string | null {
  if (typeof location === 'undefined') return null;
  return new URLSearchParams(location.search).get('diag');
}

const notes = new Map<string, string>();

/** A line for the readout, under a name: the last one said under that name is the one shown. Nothing is kept when no readout was asked for. */
export function diagNote(name: string, text: string): void {
  if (diagAsked() !== null) notes.set(name, text);
}

export interface DiagReadout {
  /** Keep the resolution where it is: the address asked for it. */
  readonly fixed: boolean;
  frame(now: number, dtMs: number, scale: number, low: boolean, building: boolean): void;
}

const KEPT = 6;

export function diagReadout(): DiagReadout | null {
  const asked = diagAsked();
  if (asked === null || typeof document === 'undefined') return null;
  const el = document.createElement('pre');
  el.className = 'diag-readout'; // not 'diag': that is the stick's diagnostics in the settings and the practice panel
  document.body.appendChild(el);
  const log: string[] = [];
  let start = 0, shown = 0, avg = 16.7, worst = 0, last = '', builds = 0, wasBuilding = false;
  // A phone shows no console: what goes wrong in the page is written here. The readout lasts as long as the page.
  const said = (what: unknown): string => (what instanceof Error ? what.message : String(what)).slice(0, 90);
  window.addEventListener('error', (e) => { log.push('error ' + said(e.error ?? e.message)); });
  window.addEventListener('unhandledrejection', (e) => { log.push('rejected ' + said(e.reason)); });
  return {
    fixed: asked === 'fixres',
    frame(now, dtMs, scale, low, building) {
      if (!start) start = now;
      if (dtMs > 0 && dtMs < 1000) {
        avg += (dtMs - avg) * 0.05;
        worst = Math.max(worst, dtMs);
      }
      const at = ((now - start) / 1000).toFixed(1) + 's ';
      const state = 'res ' + scale + (low ? ' LOW' : '') + (asked ? ' [' + asked + ']' : '');
      if (state !== last) {
        if (last) log.push(at + state);
        last = state;
      }
      if (building && !wasBuilding) builds++;
      wasBuilding = building;
      if (dtMs > 60 && dtMs < 1000) log.push(at + 'frame ' + Math.round(dtMs) + ' ms' + (building ? ' (building)' : ''));
      while (log.length > KEPT) log.shift();
      if (now - shown < 500) return;
      shown = now;
      const noted = [...notes].map(([name, text]) => name + ' ' + text).join(', ');
      el.textContent = state + (building ? ' building' : '') + '\n' + Math.round(1000 / avg) + ' fps, worst ' + Math.round(worst) + ' ms, builds ' + builds + '\n' + (noted ? noted + '\n' : '') + log.join('\n');
      worst = 0;
    },
  };
}
