import { SUPPLIERS } from '../agents/store.ts';
import { CITY_RECORD } from '../economy/city-record.ts';
import { MAX_HOUSEHOLD } from '../households/store.ts';
import { floorDiv } from '../maths/int.ts';
import { TIER_AGENTS, TIER_FIRMS, type Tier } from '../memory/tiers.ts';
import { MAX_SAFE_CENTS } from '../money/invariants.ts';
import type { World } from '../world/world.ts';

// A city's ledger record (M2.2 Ruling 4): whole numbers, cents exact. Price and wage are means over firms, rounded down.
export const LEDGER_HOUSEHOLDS = 0;
export const LEDGER_EMPLOYED = 6;
export const LEDGER_UNEMPLOYED = 7;
export const LEDGER_FIRMS = 8;
export const LEDGER_HOUSEHOLD_CASH = 9;
export const LEDGER_FIRM_CASH = 10;
export const LEDGER_PRICE = 11;
export const LEDGER_WAGE = 12;
export const LEDGER_STOCK = 13;
export const LEDGER_FIELDS = 14;

const FIELD_NAMES = [
  'householdsOf1',
  'householdsOf2',
  'householdsOf3',
  'householdsOf4',
  'householdsOf5',
  'householdsOf6',
  'employed',
  'unemployed',
  'firms',
  'householdCash',
  'firmCash',
  'price',
  'wage',
  'stock',
];
// A floor on the mean keeps every spread price above 0.
const MIN_POSTED_CENTS = 100;
// Stock is an Int32Array.
const MAX_STOCK = 2_147_483_647;

export function countPopulation(record: Float64Array): number {
  return countPopulationAt(record, 0);
}

// 0 marks an unvisited town.
export function countPopulationAt(rows: Float64Array, first: number): number {
  let people = 0;
  for (let size = 1; size <= MAX_HOUSEHOLD; size++) people += size * rows[first + LEDGER_HOUSEHOLDS + size - 1];
  return people;
}

// Counts and totals scale by people / population, rounded down; price and wage are means and stay. Dropped people join as
// one-person households out of work, and a town keeps at least SUPPLIERS firms.
export function scaleRecord(record: Float64Array, people: number, out: Float64Array): void {
  const base = countPopulation(record);
  for (let field = 0; field < LEDGER_FIELDS; field++) {
    out[field] = field === LEDGER_PRICE || field === LEDGER_WAGE ? record[field] : scaleDown(record[field], people, base);
  }
  out[LEDGER_FIRMS] = Math.max(SUPPLIERS, out[LEDGER_FIRMS]);
  out[LEDGER_UNEMPLOYED] = people - out[LEDGER_EMPLOYED];
  out[LEDGER_HOUSEHOLDS] += people - countPopulation(out);
}

// floor(value x people / base), split at base so products stay exact past 2^53.
function scaleDown(value: number, people: number, base: number): number {
  const whole = Math.floor(value / base);
  const rest = value - whole * base;
  return whole * people + Math.floor((rest * people) / base);
}

// The firm cash at a month's start.
export function computeFirstFirmCash(people: number): number {
  return scaleDown(CITY_RECORD[LEDGER_FIRM_CASH], people, countPopulation(CITY_RECORD));
}

// Per mille of households of 1-6 people (M2.2c Ruling 3), mean 2.76. Unsourced; check against UN DESA before M2.5.
export const HOUSEHOLD_MIX = /* @__PURE__ */ Uint16Array.of(220, 280, 200, 170, 80, 50);
const MIX_PEOPLE = countPeopleInMix();

function countPeopleInMix(): number {
  let people = 0;
  for (let size = 1; size <= MAX_HOUSEHOLD; size++) people += size * HOUSEHOLD_MIX[size - 1];
  return people;
}

// CITY's record scaled to the beds, in HOUSEHOLD_MIX proportions: size s gets floor(beds x mix(s) / 2,760) up to the
// largest home, and singles take the rest. Reads no look or culture.
export function fillTownRecord(beds: number, largestHome: number, out: Float64Array): void {
  scaleRecord(CITY_RECORD, beds, out);
  let seated = 0;
  for (let size = 2; size <= MAX_HOUSEHOLD; size++) {
    const households = size <= largestHome ? floorDiv(beds * HOUSEHOLD_MIX[size - 1], MIX_PEOPLE) : 0;
    out[LEDGER_HOUSEHOLDS + size - 1] = households;
    seated += size * households;
  }
  out[LEDGER_HOUSEHOLDS] = beds - seated;
}

// Keeps a whole tier crowd's firms within the firm rows (checkRecord).
export function canTierHoldFirms(record: Float64Array, tier: Tier): boolean {
  return record[LEDGER_FIRMS] * TIER_AGENTS[tier] <= TIER_FIRMS[tier] * countPopulation(record);
}

// What spawn needs to build a city that folds back into the record.
export function checkRecord(record: Float64Array, world: World): void {
  for (let field = 0; field < LEDGER_FIELDS; field++) requireWhole(record, field);
  const people = countPopulation(record);
  requirePopulation(record, people, world.agents.capacity);
  requireFirms(record[LEDGER_FIRMS], Math.min(people, world.firms.capacity));
  requireAtLeast(record, LEDGER_PRICE, MIN_POSTED_CENTS);
  requireAtLeast(record, LEDGER_WAGE, MIN_POSTED_CENTS);
  requireAtMost(record, LEDGER_STOCK, MAX_STOCK);
  requireCashTotal(record);
  requireTotalOverFirms(record, LEDGER_PRICE);
  requireTotalOverFirms(record, LEDGER_WAGE);
}

function requireWhole(record: Float64Array, field: number): void {
  const value = record[field];
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${FIELD_NAMES[field]} must be a whole number of 0 or more, not ${value}`);
  }
}

function requirePopulation(record: Float64Array, people: number, capacity: number): void {
  if (people < 1 || people > capacity) throw new RangeError(`population must be 1 to ${capacity}, not ${people}`);
  const counted = record[LEDGER_EMPLOYED] + record[LEDGER_UNEMPLOYED];
  if (counted !== people) {
    throw new RangeError(`employed + unemployed must equal the population ${people}, not ${counted}`);
  }
}

function requireFirms(firms: number, most: number): void {
  if (firms < SUPPLIERS || firms > most) throw new RangeError(`firms must be ${SUPPLIERS} to ${most}, not ${firms}`);
}

function requireAtLeast(record: Float64Array, field: number, least: number): void {
  if (record[field] < least) throw new RangeError(`${FIELD_NAMES[field]} must be ${least} or more, not ${record[field]}`);
}

function requireAtMost(record: Float64Array, field: number, most: number): void {
  if (record[field] > most) throw new RangeError(`${FIELD_NAMES[field]} must be ${most} or less, not ${record[field]}`);
}

// MINT holds minus this sum, so it must be exact; a sum past 2^53 - 1 still compares greater.
function requireCashTotal(record: Float64Array): void {
  const households = record[LEDGER_HOUSEHOLD_CASH];
  const firms = record[LEDGER_FIRM_CASH];
  if (households + firms > MAX_SAFE_CENTS) {
    throw new RangeError(`householdCash + firmCash must be ${MAX_SAFE_CENTS} or less, not ${households} + ${firms}`);
  }
}

// Every firm takes the wage, so fold sums wage x firms.
function requireTotalOverFirms(record: Float64Array, field: number): void {
  const cents = record[field];
  const firms = record[LEDGER_FIRMS];
  if (cents * firms > MAX_SAFE_CENTS) {
    throw new RangeError(`${FIELD_NAMES[field]} x firms must be ${MAX_SAFE_CENTS} or less, not ${cents} x ${firms}`);
  }
}
