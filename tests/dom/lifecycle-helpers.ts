import { vi } from 'vitest';

/**
 * Animation frames driven by hand: nothing runs until `step`, and "how many loops are alive" is
 * the number of callbacks waiting. Undo with `vi.unstubAllGlobals()`.
 */
export interface Frames { queue: Map<number, FrameRequestCallback>; step(n?: number): number }
export function manualFrames(): Frames {
  const queue = new Map<number, FrameRequestCallback>();
  let next = 1, now = 1000;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { queue.set(next, fn); return next++; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
  return {
    queue,
    /** Run `n` frames, each with every callback that was waiting when it began. Returns how many callbacks ran. */
    step(n = 1) {
      let ran = 0;
      for (let i = 0; i < n; i++) {
        const due = [...queue.values()];
        queue.clear();
        now += 16;
        for (const fn of due) fn(now);
        ran += due.length;
      }
      return ran;
    },
  };
}

/**
 * Listeners attached to one target from now on: `live` is how many are still attached, whether
 * they were taken off with `removeEventListener` or by aborting the `signal` they were added with.
 * Undo with `vi.restoreAllMocks()`.
 */
export function trackListeners(target: EventTarget): { readonly live: number; readonly added: number } {
  const live = new Set<{ type: string; fn: unknown }>();
  let added = 0;
  const add = target.addEventListener.bind(target);
  vi.spyOn(target, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
    const entry = { type, fn };
    live.add(entry); added++;
    const signal = typeof options === 'object' ? options.signal : undefined;
    signal?.addEventListener('abort', () => { live.delete(entry); }, { once: true });
    add(type, fn, options);
  });
  const remove = target.removeEventListener.bind(target);
  vi.spyOn(target, 'removeEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) => {
    for (const entry of live) if (entry.type === type && entry.fn === fn) { live.delete(entry); break; }
    remove(type, fn, options);
  });
  return { get live() { return live.size; }, get added() { return added; } };
}
