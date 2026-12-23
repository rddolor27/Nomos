import { CELL_HIDDEN, type Life } from './store.ts';

// A blob holds the cell it stands in out of doors (doorstep seat or site spot) from choosing it to the stay's end, and
// chooses the least held, so crowds spread before sharing. Life.holds and Life.seat are hashed and checkpointed.

// Stops short of CELL_HIDDEN; the most in one cell is a household of 24.
export const MAX_HELD = 254;
// No cell of the rectangle can be stood on.
export const NO_CELL = -1;

export function holdCell(life: Life, cell: number): void {
  if (life.holds[cell] < MAX_HELD) life.holds[cell]++;
}

// A hidden cell has no holders and a free one none to lose.
export function releaseCell(life: Life, cell: number): void {
  const held = life.holds[cell];
  if (held > 0 && held < CELL_HIDDEN) life.holds[cell] = held - 1;
}

// The least held standable cell of the rectangle, scanning in reading order from `first` with wrap. Standable means
// grid[base + cell] is not `blocked` (walk grid or flow field); a hidden cell is past every count.
export function findLeastHeldCell(
  holds: Uint8Array,
  grid: Uint8Array,
  base: number,
  blocked: number,
  width: number,
  left: number,
  top: number,
  across: number,
  rows: number,
  first: number,
): number {
  const tiles = across * rows;
  let column = first % across;
  let row = (first - column) / across;
  let best = NO_CELL;
  let bestHeld = CELL_HIDDEN;
  for (let n = 0; n < tiles; n++) {
    const cell = (top + row) * width + left + column;
    const held = holds[cell];
    if (held < bestHeld && grid[base + cell] !== blocked) {
      best = cell;
      bestHeld = held;
      if (held === 0) break;
    }
    column = (column + 1) % across;
    if (column === 0) row = (row + 1) % rows;
  }
  return best;
}
