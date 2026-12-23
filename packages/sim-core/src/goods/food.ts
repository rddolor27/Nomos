import { STAT_SPOILED } from '../economy/stats.ts';
import type { FirmStore } from '../firms/store.ts';
import type { World } from '../world/world.ts';
import { DAYS_ON_SALE, isFood } from './goods.ts';
import { FOOD_RING, findRingSlot, type GoodsStore } from './store.ts';

// M2.4 Ruling 2: a batch made on day m is on sale the next L days and spoils at the start of day m + L + 1.
// firms.stock is the sum of a row's slots.
export function addFood(firms: FirmStore, goods: GoodsStore, firm: number, day: number, portions: number): void {
  goods.ring[findRingSlot(firm, day)] += portions;
  firms.stock[firm] += portions;
}

// Oldest batch first; returns how many it took.
export function takeFood(firms: FirmStore, goods: GoodsStore, firm: number, day: number, portions: number): number {
  const ring = goods.ring;
  let left = portions;
  for (let age = DAYS_ON_SALE[goods.good[firm]]; age >= 1 && left > 0; age--) {
    const slot = findRingSlot(firm, day - age);
    const taken = Math.min(left, ring[slot]);
    ring[slot] -= taken;
    left -= taken;
  }
  firms.stock[firm] -= portions - left;
  return portions - left;
}

// Spoiled portions count toward the firm's waste, which food hiring reads, and the day's spoiled column.
export function spoilFood(world: World, day: number): void {
  const { firms, goods } = world;
  const stats = world.economyScratch.stats;
  const count = firms.count[0];
  for (let f = 0; f < count; f++) {
    const good = goods.good[f];
    if (!isFood(good)) continue;
    const slot = findRingSlot(f, day - DAYS_ON_SALE[good] - 1);
    const spoiled = goods.ring[slot];
    if (spoiled === 0) continue;
    goods.ring[slot] = 0;
    firms.stock[f] -= spoiled;
    goods.wasted[f] += spoiled;
    stats[STAT_SPOILED + good] += spoiled;
  }
}

// An exiting food firm spoils its whole shelf, counted as spoiled but not as waste.
export function spoilShelf(world: World, firm: number): void {
  const { firms, goods } = world;
  const first = findRingSlot(firm, 0);
  let spoiled = 0;
  for (let slot = first; slot < first + FOOD_RING; slot++) {
    spoiled += goods.ring[slot];
    goods.ring[slot] = 0;
  }
  firms.stock[firm] -= spoiled;
  world.economyScratch.stats[STAT_SPOILED + goods.good[firm]] += spoiled;
}
