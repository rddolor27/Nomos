import { SUPPLIERS } from '../agents/store.ts';
import type { EconomyParams } from '../economy/params.ts';
import { GOODS_TRADES, logPurchase } from '../economy/scratch.ts';
import { STAT_SALES_CENTS, STAT_SALES_UNITS, STAT_SOLD, STAT_SOLD_CENTS } from '../economy/stats.ts';
import { FOOD_LINKS } from '../goods/goods.ts';
import { floorDiv } from '../maths/int.ts';
import { getFirmAccount, transfer, getWalletAccount } from '../money/ledger.ts';
import { drawBelow3 } from '../random/draw.ts';
import { shuffleByKey } from '../random/shuffle.ts';
import { SHOP_DRAW } from '../random/streams.ts';
import { DAYS_PER_MONTH, getDayOfMonth } from '../time/calendar.ts';
import { GOODS, type World } from '../world/world.ts';

// Purposes of the draws on SHOP_DRAW, after search.ts's 0 to 5. food.ts takes 8 and 9.
export const SHOP_ORDER = 6;
export const SHOP_VISIT = 7;

// A9's 42 visit orders: a start link, and a step of 1 to 6 that reaches all 7 links because 7 is prime.
const VISIT_ORDERS = SUPPLIERS * (SUPPLIERS - 1);

// A9: a shopper is done at 95% met, which is 20 * unmet <= wanted.
function isNinetyFivePercentMet(unmet: number, wanted: number): boolean {
  return 20 * unmet <= wanted;
}

// A6: day j of the month buys floor((j + 1) * plan / 21) - floor(j * plan / 21), so no unit of the plan is lost.
function computeUnitsOnDay(plan: number, dayInMonth: number): number {
  return floorDiv((dayInMonth + 1) * plan, DAYS_PER_MONTH) - floorDiv(dayInMonth * plan, DAYS_PER_MONTH);
}

// A7 and A10: asks for what the buyer can pay, and marks a firm that supplied less. The day's first seller is where the
// second trip walks (M2.7).
function buyFrom(world: World, household: number, link: number, unmet: number): number {
  const { agents, firms, goods, cash, economyScratch, errands } = world;
  const firm = agents.suppliers[household * SUPPLIERS + link];
  const price = firms.price[firm];
  const wallet = getWalletAccount(cash, household);
  const ask = Math.min(unmet, Math.floor(cash.balance[wallet] / price));
  if (ask < 1) return 0;
  firms.demand[firm] += ask;
  const units = Math.min(ask, firms.stock[firm]);
  if (units < ask) agents.stockedOut[household] |= 1 << link;
  if (units > 0) {
    const cents = units * price;
    const stats = economyScratch.stats;
    firms.stock[firm] -= units;
    transfer(cash, wallet, getFirmAccount(cash, firm), cents);
    stats[STAT_SALES_UNITS] += units;
    stats[STAT_SALES_CENTS] += cents;
    stats[STAT_SOLD + goods.good[firm]] += units;
    stats[STAT_SOLD_CENTS + goods.good[firm]] += cents;
    logPurchase(economyScratch, GOODS_TRADES, firm, units, cents);
    if (errands.dayGoods[household] === 0) errands.dayGoods[household] = firm + 1;
  }
  return units;
}

// firstLink skips a goods world's food links, which still take their turn, so draws match goods off.
function visitShops(world: World, household: number, wanted: number, day: number, firstLink: number): void {
  const visitOrder = drawBelow3(world.seed, SHOP_DRAW, day, household, SHOP_VISIT, VISIT_ORDERS);
  const step = 1 + floorDiv(visitOrder, SUPPLIERS);
  let link = visitOrder % SUPPLIERS;
  let unmet = wanted;
  for (let visits = 0; visits < SUPPLIERS && !isNinetyFivePercentMet(unmet, wanted); visits++) {
    if (link >= firstLink) unmet -= buyFrom(world, household, link, unmet);
    link = (link + step) % SUPPLIERS;
  }
}

// params stays in the signature so the economy day calls every system alike.
export function runShopDay(world: World, params: EconomyParams, day: number): void {
  const households = world.agents.count[0];
  const order = world.economyScratch.order;
  const firstLink = world.globals[GOODS] === 1 ? FOOD_LINKS : 0;
  shuffleByKey(order, households, world.seed, SHOP_DRAW, day, SHOP_ORDER);
  const dayInMonth = getDayOfMonth(day);
  for (let turn = 0; turn < households; turn++) {
    const household = order[turn];
    const wanted = computeUnitsOnDay(world.agents.plannedUnits[household], dayInMonth);
    if (wanted > 0) visitShops(world, household, wanted, day, firstLink);
  }
}
