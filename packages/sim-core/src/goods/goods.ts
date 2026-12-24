import { floorDiv } from '../maths/int.ts';

// Seven goods, one per supplier link (M2.4 Ruling 1): link k sells good k + 1. Good 0 is the generic good of a world
// with goods off.
export const GENERIC = 0;
export const BREAD = 1;
export const VEGETABLES = 2;
export const FISH = 3;
export const MILK = 4;
export const CLOTH = 5;
export const TOOLS = 6;
export const FUEL = 7;
// Counts the generic good too.
export const GOOD_COUNT = 8;

export const GOOD_NAMES: readonly string[] = ['Generic', 'Bread', 'Vegetables', 'Fish', 'Milk', 'Cloth', 'Tools', 'Fuel'];
// What a town calls each good's shop until buildings name them.
export const SHOP_NAMES: readonly string[] = [
  'Shop', 'Bakery', 'Greengrocer', 'Fishmonger', 'Dairy', 'Draper', 'Smithy', 'Fuel Store',
];

// Days a batch is on sale, from R6's use-by days (inference); 0 is a kept good.
export const DAYS_ON_SALE = Uint8Array.of(0, 4, 7, 3, 14, 0, 0, 0);

// Parts of 10,000 of firm rows and of jobs.
export const SHARE_PER_10K = Int32Array.of(0, 450, 450, 450, 450, 2733, 2733, 2734);

// A worker makes 18 portions a day against 3 units, so a portion costs a sixth of a unit.
export const PORTIONS_PER_UNIT = 6;

export function isFood(good: number): boolean {
  return good >= BREAD && good <= MILK;
}

// M2.4 Ruling 2; the first FOOD_LINKS links sell food.
export const PORTIONS_PER_DAY = 3;
export const FOOD_LINKS = MILK - BREAD + 1;

export function getGoodOfLink(link: number): number {
  return link + BREAD;
}

export function computeOutputPerWorkerDay(good: number, unitsPerWorkerDay: number): number {
  return isFood(good) ? PORTIONS_PER_UNIT * unitsPerWorkerDay : unitsPerWorkerDay;
}

export function computeOpeningPrice(good: number, unitPriceCents: number): number {
  return isFood(good) ? Math.floor(unitPriceCents / PORTIONS_PER_UNIT) : unitPriceCents;
}

// Rounded up.
export function computeFoodWorkers(people: number, unitsPerWorkerDay: number): number {
  const perWorker = computeOutputPerWorkerDay(BREAD, unitsPerWorkerDay);
  return floorDiv(people * PORTIONS_PER_DAY + perWorker - 1, perWorker);
}

// Splits total over goods 1-7 by share: floors, at least `least` each, then single units to or from the good furthest
// under or over its share, ties to the lower good.
export function splitByGood(total: number, least: number, out: Int32Array | Float64Array): void {
  splitOver(total, least, BREAD, FUEL, out);
}

// splitByGood, but the foods take at least foodLeast jobs (or all the employed), since rounding can leave a small town
// short of food: 30 blobs would make 72 of the 90 portions they eat.
export function splitJobs(employed: number, foodLeast: number, out: Int32Array | Float64Array): void {
  splitByGood(employed, 0, out);
  const foods = Math.min(foodLeast, employed);
  if (countJobsInFoods(out) >= foods) return;
  splitOver(foods, 0, BREAD, MILK, out);
  splitOver(employed - foods, 0, CLOTH, FUEL, out);
}

function countJobsInFoods(units: Int32Array | Float64Array): number {
  let total = 0;
  for (let good = BREAD; good <= MILK; good++) total += units[good];
  return total;
}

// Each good's share is of the range's shares; exact below 2^53.
function splitOver(total: number, least: number, first: number, last: number, out: Int32Array | Float64Array): void {
  const goods = last - first + 1;
  if (total < least * goods) throw new RangeError(`${total} cannot give each of ${goods} goods ${least}`);
  const shares = sumShares(first, last);
  let placed = 0;
  for (let good = first; good <= last; good++) {
    out[good] = Math.max(least, Math.floor((total * SHARE_PER_10K[good]) / shares));
    placed += out[good];
  }
  for (; placed < total; placed++) out[findMostBehind(total, out, first, last, shares)]++;
  for (; placed > total; placed--) out[findMostAhead(total, out, least, first, last, shares)]--;
}

function sumShares(first: number, last: number): number {
  let shares = 0;
  for (let good = first; good <= last; good++) shares += SHARE_PER_10K[good];
  return shares;
}

function measureShortfall(total: number, units: number, good: number, shares: number): number {
  return total * SHARE_PER_10K[good] - units * shares;
}

function findMostBehind(total: number, units: Int32Array | Float64Array, first: number, last: number, shares: number): number {
  let best = first;
  for (let good = first + 1; good <= last; good++) {
    if (measureShortfall(total, units[good], good, shares) > measureShortfall(total, units[best], best, shares)) best = good;
  }
  return best;
}

// Only goods above least, so none drops below it.
function findMostAhead(
  total: number,
  units: Int32Array | Float64Array,
  least: number,
  first: number,
  last: number,
  shares: number,
): number {
  let best = -1;
  for (let good = first; good <= last; good++) {
    if (units[good] > least && (best < 0 || measureShortfall(total, units[good], good, shares) < measureShortfall(total, units[best], best, shares))) {
      best = good;
    }
  }
  return best;
}
