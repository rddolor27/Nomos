import { ACTION_IDLE, ACTION_WALK } from '../agents/actions.ts';
import { HEADING_MASK, WALK_X_Q8, WALK_Y_Q8, setHeading } from '../movement/walk.ts';
import { computePointInTileQ8, tileOf } from '../world/ground.ts';
import type { World } from '../world/world.ts';
import { DIRECTIONS } from './fields.ts';
import { MAX_RUNS, RUN_BYTES } from './runs.ts';

// A blob walks one straight run at a time and needs no wall check: findPathRuns' ways lie over open cells and never cut a corner
// (M2.7 Ruling 4).
const HEADING_SHIFT = 5;
const HALF_TURN = 128;
const TILE_Q8 = 4_096;
const TILE_CENTRE_Q8 = TILE_Q8 / 2;

// Ticks per cell in Q8. A tile is 4,096 sub-pixels and a blob covers 1,024 a tick on an axis, 724 per axis on a diagonal.
// Rounded up, so a run never ends short.
const CELL_TICKS_Q8 = new Uint16Array(DIRECTIONS);
for (let k = 0; k < DIRECTIONS; k++) {
  const speed = Math.max(Math.abs(WALK_X_Q8[k << HEADING_SHIFT]), Math.abs(WALK_Y_Q8[k << HEADING_SHIFT]));
  CELL_TICKS_Q8[k] = Math.floor((TILE_Q8 * 256 + speed - 1) / speed);
}

// A diagonal can overshoot the cell's centre by up to 723 sub-pixels, inside the cell, and snaps back.
export function countRunTicks(k: number, length: number): number {
  return (length * CELL_TICKS_Q8[k] + 255) >> 8;
}

export function countPathTicks(runs: Uint8Array, base: number, count: number): number {
  let ticks = 0;
  for (let r = 0; r < count; r++) ticks += countRunTicks(runs[base + 2 * r] >> HEADING_SHIFT, runs[base + 2 * r + 1]);
  return ticks;
}

// The list ends at the first run of length 0.
export function countRowRuns(runs: Uint8Array, base: number): number {
  let count = MAX_RUNS;
  while (count > 0 && runs[base + 2 * count - 1] === 0) count--;
  return count;
}

export function clearRuns(runs: Uint8Array, i: number): void {
  runs.fill(0, i * RUN_BYTES, (i + 1) * RUN_BYTES);
}

// Walked backward a run turns half a turn.
function headAlongRun(world: World, i: number, index: number, backward: boolean): number {
  const { agents, errands } = world;
  const forward = errands.runs[i * RUN_BYTES + 2 * index];
  const heading = backward ? (forward + HALF_TURN) & HEADING_MASK : forward;
  setHeading(agents, i, heading);
  agents.action[i] = ACTION_WALK;
  return heading;
}

// When walking backward the caller counts the index down.
export function startRun(world: World, i: number, tick: number, index: number, backward: boolean): void {
  const errands = world.errands;
  const heading = headAlongRun(world, i, index, backward);
  errands.run[i] = index;
  errands.endTick[i] = tick + countRunTicks(heading >> HEADING_SHIFT, errands.runs[i * RUN_BYTES + 2 * index + 1]);
}

// A chat already moved the run's end tick on by the pause (street/chat.ts), so it stays.
export function resumeRun(world: World, i: number, backward: boolean): void {
  headAlongRun(world, i, world.errands.run[i], backward);
}

export function halt(world: World, i: number, facing: number): void {
  const agents = world.agents;
  agents.vx[i] = 0;
  agents.vy[i] = 0;
  agents.action[i] = ACTION_IDLE;
  agents.facing[i] = facing;
}

// So the next run starts from a cell's centre, as findPathRuns counts them.
export function snapToTile(world: World, i: number): void {
  const agents = world.agents;
  agents.x[i] = computePointInTileQ8(tileOf(agents.x[i]), TILE_CENTRE_Q8);
  agents.y[i] = computePointInTileQ8(tileOf(agents.y[i]), TILE_CENTRE_Q8);
}

export function placeAtCentre(world: World, i: number, tileX: number, tileY: number): void {
  world.agents.x[i] = computePointInTileQ8(tileX, TILE_CENTRE_Q8);
  world.agents.y[i] = computePointInTileQ8(tileY, TILE_CENTRE_Q8);
}

// Scattered as populate does, so those who stand there do not stack.
export function placeAtSpot(world: World, i: number, tileX: number, tileY: number, bits: number): void {
  world.agents.x[i] = computePointInTileQ8(tileX, bits);
  world.agents.y[i] = computePointInTileQ8(tileY, bits >>> 12);
}
