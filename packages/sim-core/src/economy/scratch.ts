import { take, type Arena } from '../memory/arena.ts';
import { STATS } from './stats.ts';

// The value agents/store.ts gives an agent with no employer.
const NO_FIRM = -1;

// M2.4 Ruling 6. A power of two, so a slot is a mask.
export const TRADE_RING = 8;
const TRADE_MASK = TRADE_RING - 1;
export const PURCHASE_RING = 2 * TRADE_RING;
export const FOOD_TRADES = 0;
export const GOODS_TRADES = 1;
const RINGS = 2;

// Outside the state hash. No system holds order, weights or shares between days, so spawn/ borrows them.
export interface EconomyScratch {
  readonly order: Int32Array;
  readonly weights: Float64Array;
  readonly shares: Float64Array;
  readonly firmPrefix: Int32Array;
  readonly firmTally: Int32Array;
  readonly pay: Float64Array;
  readonly stats: Float64Array;
  readonly spellMonths: Uint8Array;
  readonly yearEmployer: Int32Array;
  readonly yearWage: Float64Array;
  readonly exiting: Uint8Array;
  // For the app's trades table: shops, never buyers. Ring r starts at slot r x TRADE_RING, and the day's
  // purchase n sits at n mod TRADE_RING.
  readonly purchaseShop: Int32Array;
  readonly purchaseUnits: Int32Array;
  readonly purchaseCents: Float64Array;
  readonly purchaseCount: Int32Array;
}

export function createEconomyScratch(arena: Arena, agents: number, firms: number): EconomyScratch {
  const scratch: EconomyScratch = {
    order: take(arena, Int32Array, agents, false),
    weights: take(arena, Float64Array, agents, false),
    shares: take(arena, Float64Array, agents, false),
    firmPrefix: take(arena, Int32Array, firms, false),
    firmTally: take(arena, Int32Array, firms, false),
    pay: take(arena, Float64Array, firms, false),
    stats: take(arena, Float64Array, STATS, false),
    spellMonths: take(arena, Uint8Array, agents, false),
    yearEmployer: take(arena, Int32Array, agents, false),
    yearWage: take(arena, Float64Array, firms, false),
    exiting: take(arena, Uint8Array, firms, false),
    purchaseShop: take(arena, Int32Array, PURCHASE_RING, false),
    purchaseUnits: take(arena, Int32Array, PURCHASE_RING, false),
    purchaseCents: take(arena, Float64Array, PURCHASE_RING, false),
    purchaseCount: take(arena, Int32Array, RINGS, false),
  };
  openYearEmployers(scratch);
  return scratch;
}

// Nobody is a stayer before the first year end; a switched or new town starts the same way (M2.2c).
export function openYearEmployers(scratch: EconomyScratch): void {
  scratch.yearEmployer.fill(NO_FIRM);
}

function findPurchaseSlot(ring: number, purchase: number): number {
  return ring * TRADE_RING + (purchase & TRADE_MASK);
}

export function clearPurchases(scratch: EconomyScratch): void {
  scratch.purchaseCount[FOOD_TRADES] = 0;
  scratch.purchaseCount[GOODS_TRADES] = 0;
}

export function logPurchase(scratch: EconomyScratch, ring: number, shop: number, units: number, cents: number): void {
  const purchase = scratch.purchaseCount[ring];
  const slot = findPurchaseSlot(ring, purchase);
  scratch.purchaseShop[slot] = shop;
  scratch.purchaseUnits[slot] = units;
  scratch.purchaseCents[slot] = cents;
  scratch.purchaseCount[ring] = purchase + 1;
}

// Copies foods then goods, oldest first, zeroing the rest so an old day never reads as a trade. Returns the count.
export function copyPurchases(scratch: EconomyScratch, shop: Int32Array, units: Int32Array, cents: Float64Array): number {
  let held = copyRing(scratch, FOOD_TRADES, 0, shop, units, cents);
  held += copyRing(scratch, GOODS_TRADES, held, shop, units, cents);
  for (let i = held; i < PURCHASE_RING; i++) {
    shop[i] = 0;
    units[i] = 0;
    cents[i] = 0;
  }
  return held;
}

function copyRing(
  scratch: EconomyScratch,
  ring: number,
  to: number,
  shop: Int32Array,
  units: Int32Array,
  cents: Float64Array,
): number {
  const made = scratch.purchaseCount[ring];
  const held = Math.min(made, TRADE_RING);
  const oldest = made - held;
  for (let i = 0; i < held; i++) {
    const slot = findPurchaseSlot(ring, oldest + i);
    shop[to + i] = scratch.purchaseShop[slot];
    units[to + i] = scratch.purchaseUnits[slot];
    cents[to + i] = scratch.purchaseCents[slot];
  }
  return held;
}
