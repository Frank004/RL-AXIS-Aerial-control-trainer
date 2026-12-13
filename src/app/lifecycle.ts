/**
 * Lifetime of everything a part of the app registers outside its own memory: event listeners,
 * animation frames, timers, idle callbacks and clean-up callbacks. A part takes a `Scope` when it starts and the
 * owner disposes the scope when the part stops; nothing registered through it outlives it.
 *
 * Listeners are removed through one `AbortController`, so the same `signal` can be handed to a
 * capture flow or to `fetch`-like work that must stop with the scope.
 */
type Listener<E extends Event> = (e: E) => void;

export class Scope {
  private ctrl = new AbortController();
  private frames = new Set<number>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private idles = new Set<number>();
  private cleanups: (() => void)[] = [];

  /** Aborts when the scope is disposed. */
  get signal(): AbortSignal { return this.ctrl.signal; }
  get disposed(): boolean { return this.ctrl.signal.aborted; }
  /** Frames and timers still waiting to run (what dispose would cancel). */
  get pendingFrames(): number { return this.frames.size; }
  get pendingTimers(): number { return this.timers.size; }
  get pendingIdles(): number { return this.idles.size; }

  /** `addEventListener` that is undone when the scope is disposed. Does nothing on a disposed scope. */
  listen<K extends keyof WindowEventMap>(target: Window, type: K, fn: Listener<WindowEventMap[K]>, options?: AddEventListenerOptions): void;
  listen<K extends keyof DocumentEventMap>(target: Document, type: K, fn: Listener<DocumentEventMap[K]>, options?: AddEventListenerOptions): void;
  listen<K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, fn: Listener<HTMLElementEventMap[K]>, options?: AddEventListenerOptions): void;
  listen(target: EventTarget, type: string, fn: Listener<Event>, options?: AddEventListenerOptions): void;
  listen(target: EventTarget, type: string, fn: Listener<never>, options: AddEventListenerOptions = {}): void {
    if (this.disposed) return;
    target.addEventListener(type, fn as EventListener, { ...options, signal: this.ctrl.signal });
  }

  /** One animation frame. Returns its id; it is cancelled if the scope is disposed first. */
  frame(fn: FrameRequestCallback): number {
    if (this.disposed) return 0;
    const id = requestAnimationFrame((now) => { this.frames.delete(id); fn(now); });
    this.frames.add(id);
    return id;
  }
  cancelFrame(id: number): void {
    if (this.frames.delete(id)) cancelAnimationFrame(id);
  }

  /** `setTimeout` that is cleared if the scope is disposed first. */
  timeout(fn: () => void, ms: number): ReturnType<typeof setTimeout> | undefined {
    if (this.disposed) return undefined;
    const id = setTimeout(() => { this.timers.delete(id); fn(); }, ms);
    this.timers.add(id);
    return id;
  }
  clearTimeout(id: ReturnType<typeof setTimeout> | undefined): void {
    if (id !== undefined && this.timers.delete(id)) clearTimeout(id);
  }

  /**
   * Runs `fn` once the browser has nothing more urgent to do, and after `maxWaitMs` at the latest.
   * Where there is no `requestIdleCallback` (Safari) it is a short timer. Dropped if the scope is
   * disposed first.
   */
  idle(fn: () => void, maxWaitMs = 2000): void {
    if (this.disposed) return;
    if (typeof requestIdleCallback !== 'function') { this.timeout(fn, Math.min(200, maxWaitMs)); return; }
    const id = requestIdleCallback(() => { this.idles.delete(id); fn(); }, { timeout: maxWaitMs });
    this.idles.add(id);
  }

  /** Runs when the scope is disposed, last registered first. On a disposed scope it runs at once. */
  onDispose(fn: () => void): void {
    if (this.disposed) fn(); else this.cleanups.push(fn);
  }

  /** A scope that ends with this one, or earlier on its own. */
  child(): Scope {
    const c = new Scope();
    this.onDispose(() => c.dispose());
    return c;
  }

  /** Idempotent: removes every listener, cancels every pending frame and timer, runs the clean-ups. */
  dispose(): void {
    if (this.disposed) return;
    this.ctrl.abort();
    for (const id of this.frames) cancelAnimationFrame(id);
    this.frames.clear();
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    for (const id of this.idles) cancelIdleCallback(id);
    this.idles.clear();
    const run = this.cleanups.reverse();
    this.cleanups = [];
    for (const fn of run) fn();
  }
}
