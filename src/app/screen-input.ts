/**
 * What the on-screen controls are holding: one stick and a few buttons, each finger told apart by
 * its pointer id. Data only, no DOM: ui/screen-controls.ts feeds it and controller.ts reads it next
 * to the keyboard and the gamepad, so no mode knows where an input came from.
 */
import type { Key } from './i18n.ts';

/** `drive`: Rings, the car is driven and flown. `air`: the car only turns in the air. */
export type ScreenMode = 'drive' | 'air';
export type ScreenButtonId = 'gas' | 'jump' | 'handbrake' | 'roll' | 'boost';
export interface ScreenButton { id: ScreenButtonId; label: Key; modes: readonly ScreenMode[] }

/**
 * The buttons, in the order they fill the grid from the top left. A button shows only where its action exists.
 * Boost is last: it takes the whole bottom row, under the thumb that holds it through a flight.
 */
export const SCREEN_BUTTONS: readonly ScreenButton[] = [
  { id: 'handbrake', label: 'pad.handbrake', modes: ['drive'] },
  // Air Roll Left or Right, as Settings says (`screenRoll`): it rolls by itself, and the stick keeps pitch and yaw.
  { id: 'roll', label: 'pad.rollLeft', modes: ['drive', 'air'] },
  { id: 'jump', label: 'pad.jump', modes: ['drive'] },
  { id: 'gas', label: 'pad.gas', modes: ['drive'] },
  { id: 'boost', label: 'pad.boost', modes: ['drive'] },
];

/** How far the thumb travels from where it landed to full deflection, in CSS pixels. */
export const STICK_TRAVEL = 52;

/** The stick for a thumb `dx` right and `dy` down (screen pixels) of where it landed: up is +y, never longer than 1. */
export function stickVector(dx: number, dy: number, travel = STICK_TRAVEL): { x: number; y: number } {
  const len = Math.hypot(dx, dy);
  if (!len) return { x: 0, y: 0 };
  const k = 1 / Math.max(travel, len);
  return { x: dx * k, y: 0 - dy * k };
}

export class ScreenInput {
  /** The stick, raw: the dead zone and the sensitivity are applied where the gamepad's are. */
  x = 0;
  y = 0;
  /** Thumb travel to full deflection: a larger stick takes a longer push. */
  travel = STICK_TRAVEL;
  private stickPointer: number | null = null;
  private originX = 0;
  private originY = 0;
  private buttons = new Map<number, ScreenButtonId>();
  /** Told when everything is dropped at once, so the view can let go too. */
  onRelease: (() => void) | null = null;

  /** A finger lands on the stick: the spot is the centre. False while another finger has the stick. */
  stickDown(pointer: number, px: number, py: number): boolean {
    if (this.stickPointer !== null) return false;
    this.stickPointer = pointer;
    this.originX = px; this.originY = py;
    this.x = 0; this.y = 0;
    return true;
  }

  /** False for any finger but the one on the stick. */
  stickMove(pointer: number, px: number, py: number): boolean {
    if (pointer !== this.stickPointer) return false;
    const v = stickVector(px - this.originX, py - this.originY, this.travel);
    this.x = v.x; this.y = v.y;
    return true;
  }

  press(pointer: number, button: ScreenButtonId) { this.buttons.set(pointer, button); }

  held(button: ScreenButtonId): boolean {
    for (const b of this.buttons.values()) if (b === button) return true;
    return false;
  }

  /** A finger leaves, or the browser takes it away. True when it was the one on the stick. */
  lift(pointer: number): boolean {
    this.buttons.delete(pointer);
    if (pointer !== this.stickPointer) return false;
    this.stickPointer = null;
    this.x = 0; this.y = 0;
    return true;
  }

  /** Drop every finger. One still on the glass does nothing until it is lifted and put down again. */
  releaseAll() {
    this.buttons.clear();
    this.stickPointer = null;
    this.x = 0; this.y = 0;
    this.onRelease?.();
  }
}
