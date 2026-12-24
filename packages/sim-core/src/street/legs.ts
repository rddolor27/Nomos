import { MAX_FIELD_CELLS, computeCellStep } from './fields.ts';
import { MAX_RUNS, NO_PATH, RUN_BYTES, TOO_FAR, findPathRuns } from './runs.ts';

// The way between any two cells (M3.2 Ruling 5). Only sites have flow fields, so a leg goes forward on a hub site's field
// and backward along the destination's own way to it, switching at the first shared cell, which has the fewest total steps.
export const NO_HUB = -1;
const HEADING_SHIFT = 5;
const HALF_TURN = 128;
const HEADING_MASK = 255;
const MAX_RUN_LENGTH = 255;
// Packs two step counts, neither over 8,160 (32 runs of 255 cells).
const STEPS_SHIFT = 16;
const STEPS_MASK = 0xffff;

// Scratch for one leg. The stamps are 0 outside a leg.
const wayFrom = new Uint8Array(RUN_BYTES);
const wayTo = new Uint8Array(RUN_BYTES);
const stamp = new Uint16Array(MAX_FIELD_CELLS);

function reverseHeading(heading: number): number {
  return (heading + HALF_TURN) & HEADING_MASK;
}

// Least Manhattan detour, the lowest site at a tie, skipping bits in `excluded`; a site that is an end of the leg wins a tie.
export function findNearestHub(
  siteX: Int32Array,
  siteY: Int32Array,
  sites: number,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  excluded: number,
): number {
  let best = NO_HUB;
  let bestScore = 0x7fffffff;
  for (let s = 0; s < sites; s++) {
    if (((excluded >> s) & 1) === 1) continue;
    const x = siteX[s];
    const y = siteY[s];
    const sum = Math.abs(fromX - x) + Math.abs(fromY - y) + Math.abs(toX - x) + Math.abs(toY - y);
    const onEnd = (x === fromX && y === fromY) || (x === toX && y === toY);
    const score = 2 * sum + (onEnd ? 0 : 1);
    if (score < bestScore) {
      best = s;
      bestScore = score;
    }
  }
  return best;
}

// Joins a run onto the last one if same heading; TOO_FAR when out of room.
function appendRun(out: Uint8Array, at: number, count: number, heading: number, length: number): number {
  if (length === 0) return count;
  const last = at + 2 * (count - 1);
  if (count > 0 && out[last] === heading && out[last + 1] + length <= MAX_RUN_LENGTH) {
    out[last + 1] += length;
    return count;
  }
  if (count === MAX_RUNS) return TOO_FAR;
  out[at + 2 * count] = heading;
  out[at + 2 * count + 1] = length;
  return count + 1;
}

function appendForward(out: Uint8Array, at: number, count: number, way: Uint8Array, steps: number): number {
  let left = steps;
  let next = count;
  for (let r = 0; left > 0 && next >= 0; r++) {
    const length = Math.min(way[2 * r + 1], left);
    next = appendRun(out, at, next, way[2 * r], length);
    left -= length;
  }
  return next;
}

// Walked backward from where the steps end to where the way starts.
function appendBackward(out: Uint8Array, at: number, count: number, way: Uint8Array, steps: number): number {
  let touched = 0;
  let covered = 0;
  while (covered < steps) covered += way[2 * touched++ + 1];
  let next = count;
  for (let r = touched - 1; r >= 0 && next >= 0; r--) {
    const length = r === touched - 1 ? way[2 * r + 1] - (covered - steps) : way[2 * r + 1];
    next = appendRun(out, at, next, reverseHeading(way[2 * r]), length);
  }
  return next;
}

// Stamps the start with 1 and each cell on with one more, or clears.
function markWay(width: number, start: number, runs: number, mark: boolean): void {
  let cell = start;
  let steps = 1;
  stamp[cell] = mark ? steps : 0;
  for (let r = 0; r < runs; r++) {
    const step = computeCellStep(wayTo[2 * r] >> HEADING_SHIFT, width);
    for (let n = wayTo[2 * r + 1]; n > 0; n--) {
      cell += step;
      stamp[cell] = mark ? ++steps : 0;
    }
  }
}

// Returns packed steps along both ways, or -1; both end at the hub, so one always meets.
function findFirstMeeting(width: number, from: number, runs: number): number {
  let cell = from;
  if (stamp[cell] !== 0) return stamp[cell] - 1;
  let steps = 0;
  for (let r = 0; r < runs; r++) {
    const step = computeCellStep(wayFrom[2 * r] >> HEADING_SHIFT, width);
    for (let n = wayFrom[2 * r + 1]; n > 0; n--) {
      cell += step;
      steps++;
      if (stamp[cell] !== 0) return (steps << STEPS_SHIFT) | (stamp[cell] - 1);
    }
  }
  return -1;
}

function joinAtMeeting(width: number, from: number, to: number, fromRuns: number, toRuns: number, out: Uint8Array, at: number): number {
  markWay(width, to, toRuns, true);
  const meeting = findFirstMeeting(width, from, fromRuns);
  markWay(width, to, toRuns, false);
  if (meeting < 0) return NO_PATH;
  const count = appendForward(out, at, 0, wayFrom, meeting >> STEPS_SHIFT);
  return count < 0 ? count : appendBackward(out, at, count, wayTo, meeting & STEPS_MASK);
}

function joinThrough(fromRuns: number, toRuns: number, out: Uint8Array, at: number): number {
  let count = 0;
  for (let r = 0; r < fromRuns && count >= 0; r++) count = appendRun(out, at, count, wayFrom[2 * r], wayFrom[2 * r + 1]);
  for (let r = toRuns - 1; r >= 0 && count >= 0; r--) count = appendRun(out, at, count, reverseHeading(wayTo[2 * r]), wayTo[2 * r + 1]);
  return count;
}

// NO_PATH when either cell is cut off from the hub, TOO_FAR when the ways need more than MAX_RUNS runs.
function planLegThrough(
  fields: Uint8Array,
  first: number,
  width: number,
  from: number,
  to: number,
  through: boolean,
  out: Uint8Array,
  at: number,
): number {
  const fromRuns = findPathRuns(fields, first, width, from, wayFrom, 0);
  if (fromRuns < 0) return fromRuns;
  const toRuns = findPathRuns(fields, first, width, to, wayTo, 0);
  if (toRuns < 0) return toRuns;
  return through ? joinThrough(fromRuns, toRuns, out, at) : joinAtMeeting(width, from, to, fromRuns, toRuns, out, at);
}

// Returns the run count, 0 for the same cell; out holds 0s unless it is a count. `via` is a site the leg must pass, or
// NO_HUB to take the least detour, trying the next best when one cannot serve. A forced hub is tried alone.
export function planLeg(
  fields: Uint8Array,
  width: number,
  height: number,
  siteX: Int32Array,
  siteY: Int32Array,
  sites: number,
  from: number,
  to: number,
  via: number,
  out: Uint8Array,
  at: number,
): number {
  out.fill(0, at, at + RUN_BYTES);
  if (from === to) return 0;
  if (via >= sites) return NO_PATH;
  const fromX = from % width;
  const toX = to % width;
  const forced = via >= 0;
  let excluded = 0;
  let failure = NO_PATH;
  for (let tries = forced ? 1 : sites; tries > 0; tries--) {
    const hub = forced ? via : findNearestHub(siteX, siteY, sites, fromX, (from - fromX) / width, toX, (to - toX) / width, excluded);
    if (hub === NO_HUB) break;
    const count = planLegThrough(fields, hub * width * height, width, from, to, forced, out, at);
    if (count >= 0) return count;
    if (count === TOO_FAR) failure = TOO_FAR;
    out.fill(0, at, at + RUN_BYTES);
    excluded |= 1 << hub;
  }
  return failure;
}
