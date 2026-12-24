import { SUPPLIERS, isLinkedBefore } from '../agents/store.ts';
import type { EconomyParams } from '../economy/params.ts';
import { getGoodOfLink } from '../goods/goods.ts';
import { PPM, mulPpm } from '../money/ppm.ts';
import { drawBelow3 } from '../random/draw.ts';
import { SHOP_DRAW } from '../random/streams.ts';
import { GOODS, type World } from '../world/world.ts';

// Purposes on SHOP_DRAW: 0-5 here, 6-7 shop.ts, 8-9 food.ts, so no two draws share a key.
export const PRICE_CHANCE = 0;
export const PRICE_LINK = 1;
export const PRICE_FIRM = 2;
export const STOCKOUT_CHANCE = 3;
export const STOCKOUT_LINK = 4;
export const STOCKOUT_FIRM = 5;

function isDrawUnderPpm(seed: number, month: number, household: number, purpose: number, ppm: number): boolean {
  return drawBelow3(seed, SHOP_DRAW, month, household, purpose, PPM) < ppm;
}

function fillWorkerPrefix(employees: Int32Array, prefix: Int32Array, firms: number): void {
  let workers = 0;
  for (let f = 0; f < firms; f++) {
    workers += employees[f];
    prefix[f] = workers;
  }
}

// A goods world's link k only takes firms of good k + 1.
function getFirstRowOfLink(world: World, link: number): number {
  return world.globals[GOODS] === 1 ? world.goods.firstRow[getGoodOfLink(link)] : 0;
}

function endRowOfLink(world: World, link: number): number {
  if (world.globals[GOODS] === 0) return world.firms.count[0];
  const good = getGoodOfLink(link);
  return world.goods.firstRow[good] + world.goods.rowCount[good];
}

// A firm of the link's rows in proportion to workers, or uniform while nobody works.
function drawFirmByWorkers(world: World, link: number, month: number, household: number, purpose: number): number {
  const low = getFirstRowOfLink(world, link);
  const end = endRowOfLink(world, link);
  const prefix = world.economyScratch.firmPrefix;
  const before = low > 0 ? prefix[low - 1] : 0;
  const workers = prefix[end - 1] - before;
  if (workers === 0) return low + drawBelow3(world.seed, SHOP_DRAW, month, household, purpose, end - low);
  const ticket = before + drawBelow3(world.seed, SHOP_DRAW, month, household, purpose, workers);
  let first = low;
  let last = end - 1;
  while (first < last) {
    const middle = (first + last) >> 1;
    if (prefix[middle] > ticket) last = middle;
    else first = middle + 1;
  }
  return first;
}

function countSet(bits: number): number {
  let count = 0;
  for (let k = 0; k < SUPPLIERS; k++) count += (bits >> k) & 1;
  return count;
}

// The link of the nth set bit, counting from 0.
function findNthSetBit(bits: number, n: number): number {
  let remaining = n;
  for (let k = 0; k < SUPPLIERS; k++) {
    if ((bits >> k) & 1) {
      if (remaining === 0) return k;
      remaining--;
    }
  }
  return -1;
}

// A11: switch to a worker-weighted firm if cheaper by xi, rounded down. An existing link is a miss. A switch clears the
// stock-out bit, so A12 cannot replace the firm just found.
function searchCheaper(world: World, params: EconomyParams, month: number, household: number): void {
  const { seed, agents, firms } = world;
  const first = household * SUPPLIERS;
  const link = drawBelow3(seed, SHOP_DRAW, month, household, PRICE_LINK, SUPPLIERS);
  const newcomer = drawFirmByWorkers(world, link, month, household, PRICE_FIRM);
  if (isLinkedBefore(agents.suppliers, first, SUPPLIERS, newcomer)) return;
  const linkedPrice = firms.price[agents.suppliers[first + link]];
  if (firms.price[newcomer] + mulPpm(linkedPrice, params.cheaperPpm) <= linkedPrice) {
    agents.suppliers[first + link] = newcomer;
    agents.stockedOut[household] &= ~(1 << link);
  }
}

// A12: replace a random stocked-out link, with A11's no-duplicate rule.
function searchStockedOut(world: World, month: number, household: number): void {
  const { seed, agents } = world;
  const stockedOut = agents.stockedOut[household];
  if (stockedOut === 0) return;
  const first = household * SUPPLIERS;
  const pick = drawBelow3(seed, SHOP_DRAW, month, household, STOCKOUT_LINK, countSet(stockedOut));
  const link = findNthSetBit(stockedOut, pick);
  const newcomer = drawFirmByWorkers(world, link, month, household, STOCKOUT_FIRM);
  if (!isLinkedBefore(agents.suppliers, first, SUPPLIERS, newcomer)) agents.suppliers[first + link] = newcomer;
}

export function searchShops(world: World, params: EconomyParams, month: number): void {
  const { seed, agents, firms, economyScratch } = world;
  fillWorkerPrefix(firms.employees, economyScratch.firmPrefix, firms.count[0]);
  const households = agents.count[0];
  for (let i = 0; i < households; i++) {
    if (isDrawUnderPpm(seed, month, i, PRICE_CHANCE, params.priceSearchPpm)) {
      searchCheaper(world, params, month, i);
    }
    if (isDrawUnderPpm(seed, month, i, STOCKOUT_CHANCE, params.stockoutSearchPpm)) {
      searchStockedOut(world, month, i);
    }
    agents.stockedOut[i] = 0;
  }
}
