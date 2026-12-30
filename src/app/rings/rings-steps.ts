/**
 * The work of making a level, in steps. A level is made while the game is running, so the work is
 * cut into steps and a frame does only some of it. A short step is a plain function. Long work is
 * a generator: each `yield` is a place where it can be left off and taken up again in a later
 * frame, so no frame has to wait for the whole of it.
 */
export type Slices = Generator<void, void, void>;
export type Step = () => void | Slices;

/** Runs a step to its end, however long it is. */
export function runWhole(step: Step): void {
  const slices = step();
  if (slices) drain(slices);
}

/** Runs long work to its end. */
export function drain(slices: Slices): void {
  while (!slices.next().done) { /* every slice, one after another */ }
}
