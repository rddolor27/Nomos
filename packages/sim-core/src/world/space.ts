// Q8 converts to float32 exactly up to 65,536 px, against 256 px for Q16.
export const SUBPIXELS = 256;
export const TILE_PX = 16;
// 8 tiles = 2^15.
export const CELL_SHIFT = 15;

export function toCell(q8: number): number {
  return q8 >> CELL_SHIFT;
}
