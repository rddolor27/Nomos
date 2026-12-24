import { AT_DOOR, DIRECTIONS, UNREACHED, computeCellStep } from './fields.ts';

// A path is at most 32 runs of (heading, length in cells), 64 bytes; a 0 length ends the list.
export const MAX_RUNS = 32;
export const RUN_BYTES = 2 * MAX_RUNS;
// No path: the cell is cut off from the door, or the way needs more than MAX_RUNS runs.
export const NO_PATH = -1;
export const TOO_FAR = -2;
const HEADING_SHIFT = 5;

// Runs lead from `from` to the door, and reversed lead home, so a home needs no field of its own. out holds 0s when the
// answer is not a count.
export function findPathRuns(fields: Uint8Array, first: number, width: number, from: number, out: Uint8Array, at: number): number {
  out.fill(0, at, at + RUN_BYTES);
  let cell = from;
  let steps = fields[first + cell];
  if (steps === UNREACHED) return NO_PATH;
  let runs = 0;
  while (steps !== AT_DOOR) {
    if (runs === MAX_RUNS) {
      out.fill(0, at, at + RUN_BYTES);
      return TOO_FAR;
    }
    const k = findWidestStep(fields, first, cell, steps, width);
    const length = measureStraightLength(fields, first, cell, computeCellStep(k, width), k);
    out[at + 2 * runs] = k << HEADING_SHIFT;
    out[at + 2 * runs + 1] = length;
    cell += length * computeCellStep(k, width);
    steps = fields[first + cell];
    runs++;
  }
  return runs;
}

// Going straight keeps the runs few.
function measureStraightLength(fields: Uint8Array, first: number, cell: number, step: number, k: number): number {
  let length = 0;
  let at = first + cell;
  while (((fields[at] >> k) & 1) === 1) {
    at += step;
    length++;
  }
  return length;
}

// The step whose straight run closes in the most, the lowest k at a tie; a diagonal cell counts 2 in the field, so odd k
// weigh double.
function findWidestStep(fields: Uint8Array, first: number, cell: number, steps: number, width: number): number {
  let best = -1;
  let bestCloser = 0;
  for (let k = 0; k < DIRECTIONS; k++) {
    if (((steps >> k) & 1) === 0) continue;
    const closer = measureStraightLength(fields, first, cell, computeCellStep(k, width), k) * (1 + (k & 1));
    if (closer > bestCloser) {
      best = k;
      bestCloser = closer;
    }
  }
  return best;
}
