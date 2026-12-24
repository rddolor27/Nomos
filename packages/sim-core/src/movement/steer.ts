import { HALF_TURN_MASK, HEADING_MASK, QUARTER_TURN } from './walk.ts';

// The wander rule for move and, through sim-protocol, the town view's look-only walkers (owner, 10 October 2026).

// Staggered by index, so a 16th of blobs redraw each tick.
export const REDRAW_TICKS = 16;
const REDRAW_MASK = REDRAW_TICKS - 1;
// Stop 1 roll in 16, start 3: a quarter idle, pauses of 85 ticks against walks of 256.
const ROLL_MASK = 15;
const STOP_ROLLS = 1;
const START_ROLLS = 3;
const START_SHIFT = 24;
// A wall met through a row edge runs along heading 64.
const ALONG_X = 64;
const ALONG_Y = 0;
// Below every heading.
export const STAND = -1;

export function findFirstRedraw(tick: number): number {
  return (REDRAW_TICKS - (tick & REDRAW_MASK)) & REDRAW_MASK;
}

// Takes the redraw's draw word w and returns a heading or STAND.
export function pickWanderHeading(heading: number, walking: boolean, w: number): number {
  const roll = w & ROLL_MASK;
  if (walking) return roll < STOP_ROLLS ? STAND : (heading + drawSmallTurn(w)) & HEADING_MASK;
  return roll < START_ROLLS ? w >>> START_SHIFT : STAND;
}

// -15 to +15, small turns likelier.
function drawSmallTurn(w: number): number {
  return ((w >>> 4) & 15) - ((w >>> 8) & 15);
}

// Mirrors the heading across the wall, then halves its angle to the wall, rounded away from it, so a blob never zigzags
// down a narrow lane. wallAlongX: the blocked step crossed a row edge.
export function reflectOffWall(heading: number, wallAlongX: boolean): number {
  const along = wallAlongX ? ALONG_X : ALONG_Y;
  const mirrored = 2 * along - heading;
  const fromWall = ((mirrored - along + QUARTER_TURN) & HALF_TURN_MASK) - QUARTER_TURN;
  return (mirrored - ((fromWall / 2) | 0)) & HEADING_MASK;
}
