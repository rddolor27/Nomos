import { SUPPLIERS, isLinkedBefore } from '../agents/store.ts';
import { getGoodOfLink, isFood, computeOpeningPrice, computeOutputPerWorkerDay } from '../goods/goods.ts';
import { assignGoods, findRingSlot } from '../goods/store.ts';
import { NO_HOME } from '../households/store.ts';
import { issue, retire, getWalletAccount } from '../money/ledger.ts';
import { draw4, drawBelow4 } from '../random/draw.ts';
import { shuffleByKey } from '../random/shuffle.ts';
import { START_DRAW } from '../random/streams.ts';
import { DAYS_PER_MONTH } from '../time/calendar.ts';
import { GOODS, type World } from '../world/world.ts';
import { checkParams, type EconomyParams } from './params.ts';

// The start is month 0. Purposes of START_DRAW's keys (month, household, purpose) and (month, household, link, purpose).
const START_MONTH = 0;
const JOBS = 0;
const LINKS = 1;
// A goods world opens its food as the day before the start's output, so it sells from the first day.
const DAY_BEFORE_START = -1;

// The replication's start (R2 KQ6, Ruling 8) on a world of exactly the preset's households.
export function startEconomy(world: World, params: EconomyParams): void {
  checkParams(params, world.tier);
  const blobs = world.agents.count[0];
  if (blobs !== params.households) {
    throw new RangeError(`the economy starts with ${params.households} households, one a blob, not ${blobs} blobs`);
  }
  world.firms.count[0] = params.firms;
  world.globals[GOODS] = params.goods;
  if (params.goods === 1) assignGoods(world.goods, params.firms);
  openHouseholds(world, params);
  hireEveryone(world, params);
  openFirms(world, params);
  linkSuppliers(world, params);
  fundHouseholds(world, params);
}

// A blob is still a whole household of the economy (M2.2 Ruling 1), so each row holds one person and no home.
function openHouseholds(world: World, params: EconomyParams): void {
  const { count, size, home } = world.households;
  count[0] = params.households;
  for (let h = 0; h < params.households; h++) {
    size[h] = 1;
    home[h] = NO_HOME;
  }
}

// Household order[i] works at firm i mod F, so every firm holds floor(H / F) workers or one more.
function hireEveryone(world: World, params: EconomyParams): void {
  const { agents, firms } = world;
  const order = world.economyScratch.order;
  shuffleByKey(order, params.households, world.seed, START_DRAW, START_MONTH, JOBS);
  for (let i = 0; i < params.households; i++) {
    const household = order[i];
    const firm = i % params.firms;
    agents.employer[household] = firm;
    agents.reservationWage[household] = params.openingWage;
    firms.employees[firm]++;
  }
}

// Stock is a day's output and last demand a month's; food stock sits in yesterday's ring slot.
function openFirms(world: World, params: EconomyParams): void {
  const { firms, goods } = world;
  for (let f = 0; f < params.firms; f++) {
    const good = goods.good[f];
    const dayOutput = computeOutputPerWorkerDay(good, params.unitsPerWorkerDay) * firms.employees[f];
    firms.price[f] = computeOpeningPrice(good, params.openingPrice);
    firms.wage[f] = params.openingWage;
    firms.stock[f] = dayOutput;
    firms.lastDemand[f] = DAYS_PER_MONTH * dayOutput;
    if (isFood(good)) goods.ring[findRingSlot(f, DAY_BEFORE_START)] = dayOutput;
  }
}

// A repeat steps on to the next firm, so no household holds one twice; with goods on, none can repeat.
function linkSuppliers(world: World, params: EconomyParams): void {
  if (params.goods === 1) {
    linkByGood(world, params);
    return;
  }
  const suppliers = world.agents.suppliers;
  for (let h = 0; h < params.households; h++) {
    const first = h * SUPPLIERS;
    for (let k = 0; k < SUPPLIERS; k++) {
      let firm = draw4(world.seed, START_DRAW, START_MONTH, h, k, LINKS) % params.firms;
      while (isLinkedBefore(suppliers, first, k, firm)) firm = (firm + 1) % params.firms;
      suppliers[first + k] = firm;
    }
  }
}

function linkByGood(world: World, params: EconomyParams): void {
  const suppliers = world.agents.suppliers;
  const { firstRow, rowCount } = world.goods;
  for (let h = 0; h < params.households; h++) {
    for (let k = 0; k < SUPPLIERS; k++) {
      const good = getGoodOfLink(k);
      suppliers[h * SUPPLIERS + k] = firstRow[good] + drawBelow4(world.seed, START_DRAW, START_MONTH, h, k, LINKS, rowCount[good]);
    }
  }
}

// populate gave every blob OPENING_CENTS; MINT tops each wallet up to the opening cash, or takes the excess back.
function fundHouseholds(world: World, params: EconomyParams): void {
  const cash = world.cash;
  for (let h = 0; h < params.households; h++) {
    const wallet = getWalletAccount(cash, h);
    const change = params.openingCash - cash.balance[wallet];
    if (change > 0) issue(cash, wallet, change);
    else if (change < 0) retire(cash, wallet, -change);
  }
}
