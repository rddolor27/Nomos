import { take, type Arena } from '../memory/arena.ts';
import { BREAD, FUEL, GOOD_COUNT, splitByGood } from './goods.ts';

// Portions by the day made, at day & mask (M2.4 Ruling 2): 16 slots hold 14 days on sale and the spoiling day.
export const FOOD_RING = 16;
const RING_MASK = FOOD_RING - 1;

// good, ring and wasted are canonical but off the arena's canonical list: hashState mixes them in last and only while
// GOODS is 1, so worlds without goods hash as before.
export interface GoodsStore {
  readonly capacity: number;
  // 0 is the generic good.
  readonly good: Uint8Array;
  // FOOD_RING slots per row; firms.stock is their sum.
  readonly ring: Int32Array;
  // Portions spoiled since the firm last decided.
  readonly wasted: Int32Array;
  // The hash's region: the three columns above and padding.
  readonly byteOffset: number;
  readonly byteLength: number;
  // Scratch by good, outside the hash; firstRow and rowCount are fixed after start or spawn.
  readonly firstRow: Int32Array;
  readonly rowCount: Int32Array;
  readonly jobs: Int32Array;
}

export function createGoodsStore(arena: Arena, capacity: number): GoodsStore {
  const good = take(arena, Uint8Array, capacity, false);
  const ring = take(arena, Int32Array, capacity * FOOD_RING, false);
  const wasted = take(arena, Int32Array, capacity, false);
  const byteLength = arena.top - good.byteOffset;
  return {
    capacity,
    good,
    ring,
    wasted,
    byteOffset: good.byteOffset,
    byteLength,
    firstRow: take(arena, Int32Array, GOOD_COUNT, false),
    rowCount: take(arena, Int32Array, GOOD_COUNT, false),
    jobs: take(arena, Int32Array, GOOD_COUNT, false),
  };
}

// A negative day wraps: day -1 is slot 15.
export function findRingSlot(firm: number, day: number): number {
  return firm * FOOD_RING + (day & RING_MASK);
}

// One row at least per good, in table order. A row keeps its good for life, since an entrant takes over the row.
export function assignGoods(goods: GoodsStore, firms: number): void {
  const { good, firstRow, rowCount } = goods;
  splitByGood(firms, 1, rowCount);
  let row = 0;
  for (let kind = BREAD; kind <= FUEL; kind++) {
    firstRow[kind] = row;
    const end = row + rowCount[kind];
    for (; row < end; row++) good[row] = kind;
  }
}
