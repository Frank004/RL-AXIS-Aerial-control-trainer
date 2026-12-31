/**
 * The line icons of the interface: one drawing per function, the same wherever that function is
 * offered, so a button that has no room for its word is still read at a glance. Each one is a
 * whole literal: the parser makes SVG elements only from markup it reads in one piece.
 *
 * A button that shows only its icon still carries its name in `aria-label` and `title`.
 * On the start-up path (the HUD and Settings use it): nothing from the Rings mode is imported here.
 */
import { html } from '../dom.ts';

export const ICONS = {
  /** Two bars: pause. */
  pause: () => html`<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.2v9.6M10.5 3.2v9.6"/></svg>`,
  /** An arrow going round: start the try again. */
  reset: () => html`<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 7.5a4.8 4.8 0 1 1 1.2 3.7"/><path d="M2.2 4.3v3.3h3.3"/></svg>`,
  /** A film camera: the camera that follows the car. */
  cam: () => html`<svg class="ico ico-cam-chase" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 4.75h7.5a1.5 1.5 0 0 1 1.5 1.5v3.5a1.5 1.5 0 0 1-1.5 1.5h-7.5a1.5 1.5 0 0 1-1.5-1.5v-3.5a1.5 1.5 0 0 1 1.5-1.5Z"/><path d="m10.75 7.2 3.5-2v5.6l-3.5-2"/></svg>`,
  /** The same camera, smaller, looking at a ring: the camera that keeps the next ring in view. */
  camRing: () => html`<svg class="ico ico-cam-ring" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 5.25h4.75A1.25 1.25 0 0 1 7.5 6.5v3a1.25 1.25 0 0 1-1.25 1.25H1.5A1.25 1.25 0 0 1 .25 9.5v-3A1.25 1.25 0 0 1 1.5 5.25Z"/><path d="m7.5 7.4 2.3-1.4v4L7.5 8.6"/><ellipse cx="13.1" cy="8" rx="2.1" ry="3.9"/></svg>`,
  /** A chevron to the left: back. */
  back: () => html`<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>`,
  /** A game controller: the bindings. */
  pad: () => html`<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.6 4.5h6.8a3.1 3.1 0 0 1 3 2.4l.6 3a1.9 1.9 0 0 1-3.3 1.6L10.5 10h-5l-1.2 1.5A1.9 1.9 0 0 1 1 9.9l.6-3a3.1 3.1 0 0 1 3-2.4Z"/><path d="M4.4 7.2h2M5.4 6.2v2M10.6 7.2h.01"/></svg>`,
  /** Keys in rows: the keyboard. */
  keys: () => html`<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4.2h12a1 1 0 0 1 1 1v5.6a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V5.2a1 1 0 0 1 1-1Z"/><path d="M3.6 6.6h.01M6 6.6h.01M8.4 6.6h.01M10.8 6.6h.01M12.4 6.6h.01M4.6 9.4h6.8"/></svg>`,
  /** A cross: clear. */
  clear: () => html`<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>`,
  /** A triangle: play. */
  play: () => html`<svg class="ico ico-solid" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6L12.8 8Z"/></svg>`,
} as const;
