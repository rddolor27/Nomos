import type { AgentStore } from '../agents/store.ts';
import { WALK_SINE_Q8 } from '../maths/tables.ts';

// Clockwise on screen: 0 down, 64 left, 128 up, 192 right.
const HEADINGS = 256;
export const HEADING_MASK = 255;
const HALF_TURN = 128;
export const HALF_TURN_MASK = 127;
export const QUARTER_TURN = 64;
const QUARTER_TURN_SHIFT = 6;
const EIGHTH_TURN = 32;
const FACING_MASK = 3;

// Q8 step per tick: -1,024 sin and 1,024 cos of 2πh / 256, 4 px in any direction.
export const WALK_X_Q8 = new Int16Array(HEADINGS);
export const WALK_Y_Q8 = new Int16Array(HEADINGS);
for (let h = 0; h < HEADINGS; h++) {
  WALK_X_Q8[h] = -computeSineQ8(h);
  WALK_Y_Q8[h] = computeSineQ8(h + QUARTER_TURN);
}

function computeSineQ8(heading: number): number {
  const k = heading & HALF_TURN_MASK;
  const sine = WALK_SINE_Q8[k <= QUARTER_TURN ? k : HALF_TURN - k];
  return (heading & HALF_TURN) === 0 ? sine : -sine;
}

// Facings 0-3 are down, left, up, right; exact diagonals round clockwise.
export function getFacing(heading: number): number {
  return ((heading + EIGHTH_TURN) >> QUARTER_TURN_SHIFT) & FACING_MASK;
}

// A heading fixes step and facing, so all three are written together.
export function setHeading(agents: AgentStore, i: number, heading: number): void {
  agents.heading[i] = heading;
  agents.vx[i] = WALK_X_Q8[heading];
  agents.vy[i] = WALK_Y_Q8[heading];
  agents.facing[i] = getFacing(heading);
}
