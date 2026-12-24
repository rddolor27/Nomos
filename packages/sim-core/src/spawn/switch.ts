import { SUPPLIERS } from '../agents/store.ts';
import { planConsumption } from '../consumption/plan.ts';
import { CITY } from '../economy/city.ts';
import { openYearEmployers } from '../economy/scratch.ts';
import { floorDiv } from '../maths/int.ts';
import { getFirmAccount, retire, getWalletAccount } from '../money/ledger.ts';
import { closeStreets, canFitStreets } from '../street/open.ts';
import type { Shops } from '../street/shops.ts';
import { DAYS_PER_MONTH, getDay, getDayOfMonth, getMonth } from '../time/calendar.ts';
import type { Ground } from '../world/ground.ts';
import { FOCUS_PENDING, NO_PLACE, TICK, type World } from '../world/world.ts';
import { stepAwayTown } from './away.ts';
import { foldToLedger } from './fold.ts';
import { countBeds, type Homes } from './homes.ts';
import {
  LEDGER_EMPLOYED,
  LEDGER_FIELDS,
  LEDGER_FIRM_CASH,
  LEDGER_HOUSEHOLD_CASH,
  LEDGER_WAGE,
  computeFirstFirmCash,
  countPopulationAt,
  countPopulation,
} from './record.ts';
import { fillFirstRecord, seatTown } from './town.ts';

// An unvisited town needs SUPPLIERS beds, a visited one a bed per person, which folding in bigger homes can exceed (M2.2c
// review).
export function canSeatTown(world: World, place: number, homes: Homes): boolean {
  return countBeds(homes) >= Math.max(SUPPLIERS, countPopulationAt(world.townRecords, place * LEDGER_FIELDS));
}

// M2.2c Ruling 2: at the day boundary, folds the live town into its row, returns its money to MINT and spawns `place`,
// keyed (place, day). Checks come before the fold, so a throw changes nothing. A restored world with no ground attached
// throws.
export function switchTown(world: World, place: number): void {
  const request = world.request;
  const attachedFor = request.place;
  request.place = NO_PLACE;
  world.focus[FOCUS_PENDING] = NO_PLACE;
  if (place === NO_PLACE || place === world.focus[0]) return;
  if (attachedFor !== place) throw new RangeError(`no ground and homes are attached for place ${place}`);
  requireSeats(world, place, request.homes);
  requireStreets(world, place, request.ground, request.shops);
  leaveTown(world);
  world.ground = request.ground;
  enterTown(world, place, request.homes, request.shops, getDay(world.globals[TICK]));
}

function requireSeats(world: World, place: number, homes: Homes): void {
  if (canSeatTown(world, place, homes)) return;
  const people = countPopulationAt(world.townRecords, place * LEDGER_FIELDS);
  throw new RangeError(`place ${place} holds ${people} people, and its homes have ${countBeds(homes)} beds`);
}

function requireStreets(world: World, place: number, ground: Ground, shops: Shops): void {
  if (canFitStreets(world, ground, shops)) return;
  throw new RangeError(
    `place ${place} has ${shops.premises} premises and ${shops.count} sites on a ${ground.width} x ${ground.height} ground, and the layout's fields cannot hold them`,
  );
}

function leaveTown(world: World): void {
  foldToLedger(world, world.recordRow);
  writeRow(world.townRecords, world.focus[0], world.recordRow);
  clearTown(world);
}

// Returns the layout to a fresh state; MINT takes back all cash. Agent columns are zeroed, culture and look included
// (nothing in spawn/ reads them, and addAgent rewrites each row), then firms, scratch, households, goods and errands.
// cultureUid stays.
function clearTown(world: World): void {
  retireCash(world);
  world.agentBytes.fill(0);
  world.economyBytes.fill(0);
  openYearEmployers(world.economyScratch);
  closeStreets(world);
}

function retireCash(world: World): void {
  const { agents, firms, cash } = world;
  for (let p = 0; p < agents.count[0]; p++) {
    const account = getWalletAccount(cash, p);
    retire(cash, account, cash.balance[account]);
  }
  for (let f = 0; f < firms.count[0]; f++) {
    const account = getFirmAccount(cash, f);
    retire(cash, account, cash.balance[account]);
  }
}

// A town entering mid-month gets the month's plans and demand so far.
function enterTown(world: World, place: number, homes: Homes, shops: Shops, day: number): void {
  const row = world.recordRow;
  if (countPopulationAt(world.townRecords, place * LEDGER_FIELDS) === 0) openTown(world, place, homes, day);
  readRow(world.townRecords, place, row);
  const dayInMonth = getDayOfMonth(day);
  if (dayInMonth !== 0) fundPayroll(row, dayInMonth);
  seatTown(world, row, homes, place, day, shops);
  if (dayInMonth !== 0) startMidMonth(world, dayInMonth);
  world.focus[0] = place;
}

// Month-end payroll waits on sales that a mid-month town missed, so its firms hold at least the month-start cash plus k/21
// of the wage bill, moved from households. A row that already holds more keeps it.
function fundPayroll(row: Float64Array, dayInMonth: number): void {
  const total = row[LEDGER_HOUSEHOLD_CASH] + row[LEDGER_FIRM_CASH];
  const monthSoFar = floorDiv(row[LEDGER_EMPLOYED] * row[LEDGER_WAGE] * dayInMonth, DAYS_PER_MONTH);
  const firms = Math.max(row[LEDGER_FIRM_CASH], Math.min(total, computeFirstFirmCash(countPopulation(row)) + monthSoFar));
  row[LEDGER_FIRM_CASH] = firms;
  row[LEDGER_HOUSEHOLD_CASH] = total - firms;
}

// Demand starts at the share the first k days would have asked, else firms read stock as long and lay off.
function startMidMonth(world: World, dayInMonth: number): void {
  planConsumption(world, CITY);
  const firms = world.firms;
  for (let f = 0; f < firms.count[0]; f++) firms.demand[f] = floorDiv(firms.lastDemand[f] * dayInMonth, DAYS_PER_MONTH);
}

// First visit: the first record advanced through every month begun before today (Ruling 8).
function openTown(world: World, place: number, homes: Homes, day: number): void {
  const row = world.recordRow;
  fillFirstRecord(world, homes, row);
  writeRow(world.townRecords, place, row);
  const months = Math.max(0, getMonth(day - 1));
  for (let month = 1; month <= months; month++) stepAwayTown(world.townRecords, place, world.seed, month, row);
}

function readRow(rows: Float64Array, town: number, out: Float64Array): void {
  const first = town * LEDGER_FIELDS;
  for (let field = 0; field < LEDGER_FIELDS; field++) out[field] = rows[first + field];
}

function writeRow(rows: Float64Array, town: number, row: Float64Array): void {
  const first = town * LEDGER_FIELDS;
  for (let field = 0; field < LEDGER_FIELDS; field++) rows[first + field] = row[field];
}
