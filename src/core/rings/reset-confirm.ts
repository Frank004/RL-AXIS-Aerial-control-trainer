/** How long the first press of Reset waits for the second (s). */
export const RESET_CONFIRM_SEC = 2.5;

/**
 * Reset from the controller or the keyboard takes two presses, so a button touched by mistake in
 * the middle of a try does not throw the try away: the first press asks, a second one inside the
 * wait resets, and with no second press the question goes away by itself.
 */
export class ResetConfirm {
  /** Seconds left to confirm; 0 when nothing is asked. */
  private left = 0;

  /** Whether a first press is waiting for the second. */
  get asking(): boolean { return this.left > 0; }

  /** A press of Reset. True when it confirms the press before it: reset now. False when it only asks. */
  press(): boolean {
    if (this.left > 0) { this.left = 0; return true; }
    this.left = RESET_CONFIRM_SEC;
    return false;
  }

  /** Time of the run going by. */
  tick(dtSec: number): void {
    if (this.left > 0) this.left = Math.max(0, this.left - dtSec);
  }

  /** The try ended some other way, or a new run started: nothing is asked any more. */
  cancel(): void { this.left = 0; }
}
