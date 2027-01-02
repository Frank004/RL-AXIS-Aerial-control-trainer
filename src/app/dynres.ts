/**
 * Dynamic resolution: when frames run long the picture is drawn with fewer pixels, so the
 * frame rate (and the feel of the controls) holds on slower graphics hardware. Pixel count
 * is what a weak GPU runs out of first; the scenes here are light in triangles and draw calls.
 *
 * It steps down quickly, steps back up cautiously, and when a step up brings the slowdown
 * back it stays down for a while (longer each time) instead of bouncing between the two.
 */
export class DynamicResolution {
  /** Resolution steps, as a share of the full pixel ratio. */
  static readonly STEPS = [1, 0.85, 0.7, 0.6, 0.5] as const;
  /** Smoothed frame time above this (under about 48 fps) drops one step. */
  static readonly SLOW_MS = 21;
  /** Smoothed frame time below this (a clean 60 Hz or better) may climb one step. */
  static readonly FAST_MS = 17.4;

  private step = 0;
  private avg = 16.7;
  private sinceChange = 0;
  private sinceRaise = Infinity;
  /** Lowest step index it may climb back to while a lock is running. */
  private ceiling = 0;
  private lockLeft = 0;
  private lockLength = 60_000;

  get scale(): number {
    return DynamicResolution.STEPS[this.step];
  }

  /** Feed one frame interval in milliseconds. Returns true when the scale changed. */
  update(dtMs: number): boolean {
    if (!(dtMs > 0) || dtMs > 250) return false; // tab was hidden or the page stalled: not a rendering cost
    this.avg += (Math.min(dtMs, 50) - this.avg) * 0.05;
    this.sinceChange += dtMs;
    this.sinceRaise += dtMs;
    if (this.lockLeft > 0) {
      this.lockLeft -= dtMs;
      if (this.lockLeft <= 0) this.ceiling = 0;
    }
    if (this.sinceChange < 1000) return false;

    const last = DynamicResolution.STEPS.length - 1;
    if (this.avg > DynamicResolution.SLOW_MS && this.step < last) {
      if (this.sinceRaise < 6000) {
        // The step up we just tried is what made it slow: stay below it for a while.
        this.ceiling = this.step + 1;
        this.lockLeft = this.lockLength;
        this.lockLength = Math.min(600_000, this.lockLength * 2);
      }
      this.step++;
      this.changed();
      return true;
    }
    if (this.avg < DynamicResolution.FAST_MS && this.sinceChange >= 4000 && this.step > this.ceiling) {
      this.step--;
      this.sinceRaise = 0;
      this.changed();
      return true;
    }
    return false;
  }

  private changed(): void {
    this.sinceChange = 0;
    this.avg = 16.7; // judge the new resolution on its own frames
  }
}

/**
 * The lighter drawing a struggling machine falls back to, once its resolution is at the lowest steps. It
 * changes how the floor and the scenery look, so it must not come and go in the middle of a flight: once
 * on, it stays on while something is played, however the resolution climbs back, and is looked at afresh
 * when nothing is (a menu, a summary).
 */
export class LowDetail {
  /** Resolution at or under this share of the full one is where the lighter drawing starts. */
  static readonly SCALE = 0.6;
  private on = false;

  get low(): boolean {
    return this.on;
  }

  /** Feed the resolution of the frame, and whether nothing is being played in it. */
  update(scale: number, resting: boolean): void {
    if (scale <= LowDetail.SCALE) this.on = true;
    else if (resting) this.on = false;
  }
}

/**
 * The realistic picture (realistic.ts) is the first thing a machine short of time goes without: the moment the
 * resolution has to come down while it is drawn, it is shed, before any pixel is. Like the lighter drawing it must
 * not come and go in the middle of a flight: once shed it stays shed while something is played, and is tried afresh
 * when nothing is (a menu, a summary).
 */
export class HeavyLook {
  private off = false;

  get shed(): boolean {
    return this.off;
  }

  /** Feed the resolution of the frame, whether the realistic picture was drawn in the last one, and whether nothing is being played. */
  update(scale: number, drawn: boolean, resting: boolean): void {
    if (drawn && scale < 1) this.off = true;
    else if (resting) this.off = false;
  }
}
