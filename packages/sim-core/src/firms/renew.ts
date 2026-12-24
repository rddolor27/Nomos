import type { EconomyParams } from '../economy/params.ts';
import { STAT_EXITS, STAT_WRITE_OFF } from '../economy/stats.ts';
import { spoilShelf } from '../goods/food.ts';
import { isFood } from '../goods/goods.ts';
import type { GoodsStore } from '../goods/store.ts';
import { mulPpm } from '../money/ppm.ts';
import type { World } from '../world/world.ts';
import type { FirmStore } from './store.ts';

// idleMonths is a byte.
const MAX_IDLE_MONTHS = 255;

// A firm exits after idleMonthsToExit idle months, or at once when it paid under shortPayExitPpm (M2.3 Ruling 5); its
// stock is written off (food spoils) and the row re-enters at the mean price of its kind, food or not. exiting marks
// firms with workers still to lay off.
export function closeFirmMonth(world: World, params: EconomyParams): void {
  const { firms, goods } = world;
  const { exiting, pay, stats } = world.economyScratch;
  const count = firms.count[0];
  // Ruling 7: means are taken before any exit, so the order of exits cannot change them.
  const foodPrice = computeMeanPrice(firms, goods, count, true);
  const goodsPrice = computeMeanPrice(firms, goods, count, false);
  const wage = Math.floor(sumColumn(firms.wage, count) / count);
  let exits = 0;
  let writtenOff = 0;
  for (let f = 0; f < count; f++) {
    const idle = firms.employees[f] === 0 && firms.demand[f] === 0;
    const idleMonths = idle ? Math.min(firms.idleMonths[f] + 1, MAX_IDLE_MONTHS) : 0;
    const shortPay = hasPaidShort(firms, pay, f, params.shortPayExitPpm);
    exiting[f] = shortPay ? 1 : 0;
    if (shortPay || hasIdledOut(params, idleMonths)) {
      const food = isFood(goods.good[f]);
      if (food) spoilShelf(world, f);
      else writtenOff += firms.stock[f];
      reenter(firms, goods, f, food ? foodPrice : goodsPrice, wage, params.demandFloor);
      exits++;
    } else {
      firms.idleMonths[f] = idleMonths;
      firms.lastDemand[f] = firms.demand[f];
      firms.demand[f] = 0;
    }
  }
  stats[STAT_EXITS] += exits;
  stats[STAT_WRITE_OFF] += writtenOff;
}

function sumColumn(column: Float64Array, count: number): number {
  let total = 0;
  for (let f = 0; f < count; f++) total += column[f];
  return total;
}

function computeMeanPrice(firms: FirmStore, goods: GoodsStore, count: number, food: boolean): number {
  let total = 0;
  let rows = 0;
  for (let f = 0; f < count; f++) {
    if (isFood(goods.good[f]) !== food) continue;
    total += firms.price[f];
    rows++;
  }
  return rows === 0 ? 0 : Math.floor(total / rows);
}

function hasIdledOut(params: EconomyParams, idleMonths: number): boolean {
  return params.idleMonthsToExit > 0 && idleMonths >= params.idleMonthsToExit;
}

// pay is what A15 paid each worker, short of the wage when cash could not cover payroll.
function hasPaidShort(firms: FirmStore, pay: Float64Array, f: number, shortPayExitPpm: number): boolean {
  return firms.employees[f] > 0 && pay[f] < mulPpm(firms.wage[f], shortPayExitPpm);
}

// No money moves: an idle firm's cash is zero, and a short payer keeps the few cents A15 left.
function reenter(firms: FirmStore, goods: GoodsStore, f: number, price: number, wage: number, demandFloor: number): void {
  firms.price[f] = price;
  firms.wage[f] = wage;
  firms.stock[f] = 0;
  firms.demand[f] = 0;
  firms.lastDemand[f] = demandFloor;
  firms.vacancy[f] = 0;
  firms.notice[f] = 0;
  firms.monthsFull[f] = 0;
  firms.idleMonths[f] = 0;
  goods.wasted[f] = 0;
}
