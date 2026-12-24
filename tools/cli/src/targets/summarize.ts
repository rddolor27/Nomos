import { DAYS_PER_MONTH, PORTIONS_PER_UNIT } from '@nomos/sim-core';
import { computeMean, computeSampleSd } from './judge.ts';
import type { TargetId } from './targets.ts';

// Flow-log schema 2.
export const SUMMARY_COLUMNS = [
  'unemployed', 'vacancies', 'price_mean', 'wage_mean', 'stock', 'size_squares', 'size_cubes', 'sales_units',
  'sales_cents', 'price_changes', 'price_change_ppm', 'hires', 'switches', 'firings', 'wage_bill', 'exits', 'produced',
  'job_visits', 'above_markup', 'spell_months', 'long_spells', 'stayers', 'stayer_cuts',
  'sold_cents_bread', 'sold_cents_vegetables', 'sold_cents_fish', 'sold_cents_milk',
  'made_bread', 'made_vegetables', 'made_fish', 'made_milk',
  'spoiled_bread', 'spoiled_vegetables', 'spoiled_fish', 'spoiled_milk',
  'eaten', 'unmet',
] as const;

export type SummaryColumn = (typeof SUMMARY_COLUMNS)[number];
export type SummaryColumns = Readonly<Record<SummaryColumn, Float64Array>>;
export type TargetValues = Readonly<Record<TargetId, number>>;

export interface SummaryMeta {
  readonly size: number;
  readonly days: number;
  readonly warmUpDays: number;
  readonly params: { readonly firms: number; readonly openingPrice: number };
}

// The targets table's crisis test: unemployment_sd at most 0.10 and unemployment_mean below 0.90.
const CRISIS_SD = 0.1;
const CRISIS_MEAN = 0.9;
const LAST_DAY = DAYS_PER_MONTH - 1;

// Months first up to last, exclusive. A window month needs the month before it, for its start levels and its prior
// sales, so month 0 never counts.
interface Window {
  readonly first: number;
  readonly last: number;
}

function computeWindow(meta: SummaryMeta): Window {
  const first = Math.max(Math.ceil(meta.warmUpDays / DAYS_PER_MONTH), 1);
  return { first, last: Math.max(first, Math.floor(meta.days / DAYS_PER_MONTH)) };
}

function mapMonths(w: Window, read: (month: number) => number): number[] {
  const values: number[] = [];
  for (let month = w.first; month < w.last; month++) values.push(read(month));
  return values;
}

function sumMonth(column: Float64Array, month: number): number {
  let total = 0;
  for (let day = month * DAYS_PER_MONTH; day < (month + 1) * DAYS_PER_MONTH; day++) total += column[day];
  return total;
}

function sumEachMonth(column: Float64Array, w: Window): number[] {
  return mapMonths(w, (month) => sumMonth(column, month));
}

// A level at a month's end is its last day's, and at its start the day before its day 0 (the previous month's last).
function readEndLevels(column: Float64Array, w: Window): number[] {
  return mapMonths(w, (month) => column[month * DAYS_PER_MONTH + LAST_DAY]);
}

function readStartLevels(column: Float64Array, w: Window): number[] {
  return mapMonths(w, (month) => column[month * DAYS_PER_MONTH - 1]);
}

function sumValues(values: readonly number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum;
}

// An undefined rate is NaN, which no band holds.
function divideOrNaN(numerator: number, denominator: number): number {
  return denominator === 0 ? NaN : numerator / denominator;
}

function computeGrowth(now: readonly number[], before: readonly number[]): number[] {
  return now.map((value, i) => value / before[i] - 1);
}

function computeCorrelation(x: readonly number[], y: readonly number[]): number {
  const centerX = computeMean(x);
  const centerY = computeMean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - centerX) * (y[i] - centerY);
    sxx += (x[i] - centerX) * (x[i] - centerX);
    syy += (y[i] - centerY) * (y[i] - centerY);
  }
  return sxy / Math.sqrt(sxx * syy);
}

// Counts per firm-month and per person-month, pooled over the window. The flow columns are zero outside the days that
// write them, so a window's total takes the year ends inside it and nothing else.
function computeFlowRates(c: SummaryColumns, w: Window, meta: SummaryMeta) {
  const sumFlow = (column: Float64Array): number => sumValues(sumEachMonth(column, w));
  const firmMonths = (w.last - w.first) * meta.params.firms;
  const unemployedAtStart = sumValues(readStartLevels(c.unemployed, w));
  const employedAtStart = (w.last - w.first) * meta.size - unemployedAtStart;
  const unemployedAtEnd = sumValues(readEndLevels(c.unemployed, w));
  return {
    price_change_share: divideOrNaN(sumFlow(c.price_changes), firmMonths),
    stayer_cut_share: divideOrNaN(sumFlow(c.stayer_cuts), sumFlow(c.stayers)),
    job_finding: divideOrNaN(sumFlow(c.hires), unemployedAtStart),
    markup: divideOrNaN(sumFlow(c.sales_cents), sumFlow(c.wage_bill)),
    hires_rate: divideOrNaN(sumFlow(c.hires) + sumFlow(c.switches), employedAtStart),
    layoff_rate: divideOrNaN(sumFlow(c.firings), employedAtStart),
    job_to_job: divideOrNaN(sumFlow(c.switches), employedAtStart),
    exit_rate: divideOrNaN(sumFlow(c.exits), firmMonths),
    long_spell_share: divideOrNaN(sumFlow(c.long_spells), unemployedAtEnd),
    mean_spell_months: divideOrNaN(sumFlow(c.spell_months), unemployedAtEnd),
    price_change_size: divideOrNaN(sumFlow(c.price_change_ppm), sumFlow(c.price_changes)),
    above_markup_share: divideOrNaN(sumFlow(c.above_markup), firmMonths),
    visit_success: divideOrNaN(sumFlow(c.hires), sumFlow(c.job_visits)),
  };
}

const FOODS = ['bread', 'vegetables', 'fish', 'milk'] as const;

// A window's total of one flow over the four foods.
function sumFoodFlow(c: SummaryColumns, w: Window, flow: 'sold_cents' | 'made' | 'spoiled'): number {
  let sum = 0;
  for (const food of FOODS) sum += sumValues(sumEachMonth(c[`${flow}_${food}`], w));
  return sum;
}

// A month's output in units of goods: what the goods firms made, plus the food made at PORTIONS_PER_UNIT portions to the
// unit, since a worker-day makes 18 portions or 3 units. `produced` counts goods alone (M2.4 review), and a world without
// goods makes no food, so its output is `produced` as before.
function computeMonthOutput(c: SummaryColumns, month: number): number {
  let portions = 0;
  for (const food of FOODS) portions += sumMonth(c[`made_${food}`], month);
  return sumMonth(c.produced, month) + portions / PORTIONS_PER_UNIT;
}

function listOutputs(c: SummaryColumns, w: Window): number[] {
  return mapMonths(w, (month) => computeMonthOutput(c, month));
}

function listPriorOutputs(c: SummaryColumns, w: Window): number[] {
  return mapMonths(w, (month) => computeMonthOutput(c, month - 1));
}

// M2.4's reported shares: food's part of all spending in cents, the part of the food made that spoiled, and the part of the
// portions wanted that went short. A world with goods off has no food, so the last two are undefined.
function computeFoodShares(c: SummaryColumns, w: Window) {
  const eaten = sumValues(sumEachMonth(c.eaten, w));
  const unmet = sumValues(sumEachMonth(c.unmet, w));
  return {
    food_share: divideOrNaN(sumFoodFlow(c, w, 'sold_cents'), sumValues(sumEachMonth(c.sales_cents, w))),
    spoil_share: divideOrNaN(sumFoodFlow(c, w, 'spoiled'), sumFoodFlow(c, w, 'made')),
    unmet_share: divideOrNaN(unmet, eaten + unmet),
  };
}

function measureStockAndPrice(c: SummaryColumns, w: Window, meta: SummaryMeta) {
  const stock = readEndLevels(c.stock, w);
  const monthlySales = sumEachMonth(c.sales_units, w);
  return {
    stock_months: computeMean(stock.map((units, i) => divideOrNaN(units, monthlySales[i]))),
    price_ratio: computeMean(readEndLevels(c.price_mean, w)) / meta.params.openingPrice,
  };
}

function measureCycle(c: SummaryColumns, w: Window, people: number) {
  const unemployed = readEndLevels(c.unemployed, w);
  const u = unemployed.map((n) => n / people);
  const priorU = readStartLevels(c.unemployed, w).map((n) => n / people);
  const vacancyRate = readEndLevels(c.vacancies, w).map((open, i) => open / (people - unemployed[i] + open));
  return {
    unemployment_mean: computeMean(u),
    unemployment_sd: computeSampleSd(u),
    phillips: computeCorrelation(computeGrowth(readEndLevels(c.wage_mean, w), readStartLevels(c.wage_mean, w)), u),
    // Output is everything made, goods and food. Sales follow demand and stock, and measured on them Okun's sign came out
    // positive (M2.3 review).
    okun: computeCorrelation(computeGrowth(listOutputs(c, w), listPriorOutputs(c, w)), u.map((value, i) => value - priorU[i])),
    beveridge: computeCorrelation(vacancyRate, u),
  };
}

// From the raw moments of firm size: with mu the mean size, m2 = E[x^2] - mu^2 and m3 = E[x^3] - 3 mu E[x^2] + 2 mu^3.
function computeSkewness(meanSize: number, meanSquares: number, meanCubes: number): number {
  const m2 = meanSquares - meanSize * meanSize;
  const m3 = meanCubes - 3 * meanSize * meanSquares + 2 * meanSize * meanSize * meanSize;
  return m2 > 0 ? m3 / (m2 * Math.sqrt(m2)) : NaN;
}

function computeSizeSkew(c: SummaryColumns, w: Window, meta: SummaryMeta): number {
  const firms = meta.params.firms;
  const squares = readEndLevels(c.size_squares, w);
  const cubes = readEndLevels(c.size_cubes, w);
  const skews = readEndLevels(c.unemployed, w).map((unemployed, i) =>
    computeSkewness((meta.size - unemployed) / firms, squares[i] / firms, cubes[i] / firms),
  );
  return computeMean(skews);
}

export function summarize(columns: SummaryColumns, meta: SummaryMeta): TargetValues {
  const w = computeWindow(meta);
  const cycle = measureCycle(columns, w, meta.size);
  return {
    ...computeFlowRates(columns, w, meta),
    ...computeFoodShares(columns, w),
    ...measureStockAndPrice(columns, w, meta),
    ...cycle,
    size_skew: computeSizeSkew(columns, w, meta),
    no_crisis: cycle.unemployment_sd <= CRISIS_SD && cycle.unemployment_mean < CRISIS_MEAN ? 1 : 0,
  };
}
