import { BREAD, FUEL, GENERIC, GOOD_COUNT, GOOD_NAMES, isFood } from '../goods/goods.ts';
import { getFirmAccount, getWalletAccount } from '../money/ledger.ts';
import type { World } from '../world/world.ts';

// The flow-log row, unhashed. Any change to a column, its order or meaning bumps FLOW_LOG_SCHEMA: runs are read by name.
// In a goods world, unit columns and price_mean count goods firms alone; sales_cents is all revenue (schema 2, M2.4).
export const FLOW_LOG_SCHEMA = 2;

export const STAT_UNEMPLOYED = 0;
export const STAT_VACANCIES = 1;
export const STAT_PRICE_MEAN = 2;
export const STAT_WAGE_MEAN = 3;
export const STAT_HOUSEHOLD_CASH = 4;
export const STAT_FIRM_CASH = 5;
export const STAT_STOCK = 6;
export const STAT_SIZE_SQUARES = 7;
export const STAT_SIZE_CUBES = 8;
// Per good. Food stock is in portions; the mean posted price is in cents, 0 where no firm sells the good.
export const STAT_GOOD_STOCK = 9;
export const STAT_GOOD_PRICE = 17;

// Flows from here, each group headed by the days it is written. Every day:
export const STAT_SALES_UNITS = 25;
export const STAT_SALES_CENTS = 26;
// A month's first day. PRICE_CHANGE_PPM adds up the sizes of the changes.
export const STAT_PRICE_CHANGES = 27;
export const STAT_PRICE_CHANGE_PPM = 28;
export const STAT_HIRES = 29;
export const STAT_SWITCHES = 30;
// A month's last day, and STAT_FIRINGS also the day of a layoff shock.
export const STAT_FIRINGS = 31;
export const STAT_WAGE_BILL = 32;
export const STAT_PROFITS_PAID = 33;
export const STAT_EXITS = 34;
export const STAT_ISSUED = 35;
// Every day.
export const STAT_PRODUCED = 36;
// A month's last day: units, from firms that exit.
export const STAT_WRITE_OFF = 37;
// A month's first day. ABOVE_MARKUP counts firms after repricing.
export const STAT_JOB_VISITS = 38;
export const STAT_ABOVE_MARKUP = 39;
// A month's last day.
export const STAT_SPELL_MONTHS = 40;
export const STAT_LONG_SPELLS = 41;
// A year's last day: people at the same firm as a year before, and those whose firm's wage is lower.
export const STAT_STAYERS = 42;
export const STAT_STAYER_CUTS = 43;
// Nothing writes it until M5's treasury.
export const STAT_TAXES = 44;
// Per good, daily. For each food, made = sold + spoiled + the change in stock.
export const STAT_SOLD = 45;
export const STAT_SOLD_CENTS = 53;
export const STAT_MADE = 61;
export const STAT_SPOILED = 69;
// Every day, in portions. Unmet is for lack of cash or of a shop with stock.
export const STAT_EATEN = 77;
export const STAT_UNMET = 78;

export const STATS = 79;

const LEVEL_NAMES: readonly string[] = [
  'unemployed', 'vacancies', 'price_mean', 'wage_mean', 'household_cash', 'firm_cash', 'stock', 'size_squares', 'size_cubes',
];
const FLOW_NAMES: readonly string[] = [
  'sales_units', 'sales_cents', 'price_changes', 'price_change_ppm', 'hires', 'switches', 'firings', 'wage_bill',
  'profits_paid', 'exits', 'issued', 'produced', 'write_off', 'job_visits', 'above_markup', 'spell_months', 'long_spells',
  'stayers', 'stayer_cuts', 'taxes',
];

function createGoodColumns(column: string): string[] {
  return GOOD_NAMES.map((name) => `${column}_${name.toLowerCase()}`);
}

function createStatNames(): string[] {
  return [
    ...LEVEL_NAMES,
    ...createGoodColumns('stock'),
    ...createGoodColumns('price'),
    ...FLOW_NAMES,
    ...createGoodColumns('sold'),
    ...createGoodColumns('sold_cents'),
    ...createGoodColumns('made'),
    ...createGoodColumns('spoiled'),
    'eaten',
    'unmet',
  ];
}

export const STAT_NAMES: readonly string[] = createStatNames();

const FIRST_FLOW = STAT_SALES_UNITS;
// spellMonths is a byte, and a spell that long is long whatever its exact length.
const MAX_SPELL_MONTHS = 255;
// 27 weeks is 6.2 months (R2 KQ2), and six whole months stands in for it.
const LONG_SPELL_MONTHS = 6;

export function clearFlows(stats: Float64Array): void {
  for (let slot = FIRST_FLOW; slot < STATS; slot++) stats[slot] = 0;
}

export function recordDay(world: World): void {
  recordHouseholds(world);
  recordFirms(world);
}

function recordHouseholds(world: World): void {
  const { agents, cash } = world;
  const households = agents.count[0];
  let unemployed = 0;
  let cents = 0;
  for (let h = 0; h < households; h++) {
    if (agents.employer[h] < 0) unemployed++;
    cents += cash.balance[getWalletAccount(cash, h)];
  }
  const stats = world.economyScratch.stats;
  stats[STAT_UNEMPLOYED] = unemployed;
  stats[STAT_HOUSEHOLD_CASH] = cents;
}

function recordFirms(world: World): void {
  const { firms, goods, cash } = world;
  const stats = world.economyScratch.stats;
  const count = firms.count[0];
  let vacancies = 0;
  let wages = 0;
  let cents = 0;
  let squares = 0;
  let cubes = 0;
  for (let good = GENERIC; good < GOOD_COUNT; good++) {
    stats[STAT_GOOD_STOCK + good] = 0;
    stats[STAT_GOOD_PRICE + good] = 0;
  }
  for (let f = 0; f < count; f++) {
    const workers = firms.employees[f];
    const good = goods.good[f];
    vacancies += firms.vacancy[f];
    wages += firms.wage[f];
    cents += cash.balance[getFirmAccount(cash, f)];
    stats[STAT_GOOD_STOCK + good] += firms.stock[f];
    stats[STAT_GOOD_PRICE + good] += firms.price[f];
    squares += workers * workers;
    cubes += workers * workers * workers;
  }
  stats[STAT_VACANCIES] = vacancies;
  stats[STAT_WAGE_MEAN] = wages / count;
  stats[STAT_FIRM_CASH] = cents;
  stats[STAT_SIZE_SQUARES] = squares;
  stats[STAT_SIZE_CUBES] = cubes;
  settleGoodLevels(world);
}

// Price slots hold sums until here. The generic good holds every row no other good took.
function settleGoodLevels(world: World): void {
  const { firms, goods } = world;
  const stats = world.economyScratch.stats;
  let genericRows = firms.count[0];
  for (let good = BREAD; good <= FUEL; good++) genericRows -= goods.rowCount[good];
  let goodsRows = 0;
  let goodsPrices = 0;
  let goodsStock = 0;
  for (let good = GENERIC; good < GOOD_COUNT; good++) {
    const rows = good === GENERIC ? genericRows : goods.rowCount[good];
    const prices = stats[STAT_GOOD_PRICE + good];
    stats[STAT_GOOD_PRICE + good] = rows > 0 ? prices / rows : 0;
    if (isFood(good)) continue;
    goodsRows += rows;
    goodsPrices += prices;
    goodsStock += stats[STAT_GOOD_STOCK + good];
  }
  stats[STAT_PRICE_MEAN] = goodsPrices / goodsRows;
  stats[STAT_STOCK] = goodsStock;
}

// spellMonths counts month ends out of work, so whole months out are one fewer.
export function recordMonth(world: World): void {
  const { agents, economyScratch } = world;
  const { spellMonths, stats } = economyScratch;
  const people = agents.count[0];
  let months = 0;
  let long = 0;
  for (let h = 0; h < people; h++) {
    if (agents.employer[h] >= 0) {
      spellMonths[h] = 0;
      continue;
    }
    spellMonths[h] = Math.min(spellMonths[h] + 1, MAX_SPELL_MONTHS);
    const out = spellMonths[h] - 1;
    months += out;
    if (out >= LONG_SPELL_MONTHS) long++;
  }
  stats[STAT_SPELL_MONTHS] += months;
  stats[STAT_LONG_SPELLS] += long;
}

// Reads both columns before overwriting them with this year's.
export function recordYear(world: World): void {
  const { agents, firms, economyScratch } = world;
  const { yearEmployer, yearWage, stats } = economyScratch;
  const people = agents.count[0];
  let stayers = 0;
  let cuts = 0;
  for (let h = 0; h < people; h++) {
    const employer = agents.employer[h];
    if (employer >= 0 && employer === yearEmployer[h]) {
      stayers++;
      if (firms.wage[employer] < yearWage[employer]) cuts++;
    }
    yearEmployer[h] = employer;
  }
  const count = firms.count[0];
  for (let f = 0; f < count; f++) yearWage[f] = firms.wage[f];
  stats[STAT_STAYERS] += stayers;
  stats[STAT_STAYER_CUTS] += cuts;
}
