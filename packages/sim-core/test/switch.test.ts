import { describe, expect, it } from 'vitest';
import { SUPPLIERS } from '../src/agents/store.ts';
import { attachTown, runDayBoundary, requestTown } from '../src/day/day.ts';
import { CITY_RECORD } from '../src/economy/city-record.ts';
import { ECONOMY_TICKS } from '../src/economy/economy.ts';
import { STAT_WAGE_BILL } from '../src/economy/stats.ts';
import { TIER_AGENTS, TIER_MEMORY_BYTES } from '../src/memory/tiers.ts';
import { OK, checkInvariants } from '../src/money/invariants.ts';
import { MINT } from '../src/money/ledger.ts';
import { draw2 } from '../src/random/draw.ts';
import { SPAWN_DRAW } from '../src/random/streams.ts';
import { stepAwayTown } from '../src/spawn/away.ts';
import { foldToLedger } from '../src/spawn/fold.ts';
import { createHomes, createStandInTownHomes, fitHouseholds, type Homes } from '../src/spawn/homes.ts';
import {
  LEDGER_EMPLOYED,
  LEDGER_FIELDS,
  LEDGER_FIRM_CASH,
  LEDGER_HOUSEHOLDS,
  LEDGER_HOUSEHOLD_CASH,
  LEDGER_PRICE,
  LEDGER_UNEMPLOYED,
  LEDGER_WAGE,
  countPopulation,
  scaleRecord,
  fillTownRecord,
} from '../src/spawn/record.ts';
import { createStandInTown, seatTown } from '../src/spawn/town.ts';
import { step } from '../src/step/step.ts';
import { NO_SHOPS } from '../src/street/shops.ts';
import { TICKS_PER_DAY } from '../src/time/calendar.ts';
import { takeCheckpoint, restoreWorld, hashState } from '../src/world/checkpoint.ts';
import { standInGround, type Ground } from '../src/world/ground.ts';
import { MAX_TOWNS, NO_PLACE, TICK, createWorld, readCurrentTick, layoutWorld, type World } from '../src/world/world.ts';
import { run } from './run.ts';
import { createFoldedRecord } from '../src/spawn/fold.ts';
import { sumRecordCashCents } from './books.ts';

const SEED = 42;
// Place 0 is live at tick 0 with 1,000 beds on the stand-in ground. Place 1 has 600 on a smaller ground, and any other place
// 300.
const PEOPLE = [1_000, 600];
const OTHER_PEOPLE = 300;
const GROUND = standInGround();
const SMALL_GROUND: Ground = { width: 64, height: 64, walk: new Uint8Array(64 * 64).fill(1) };
// The stand-in homes have 6 beds each.
const LARGEST_HOME = 6;

function pickGround(place: number): Ground {
  return place === 1 ? SMALL_GROUND : GROUND;
}

function buildHomes(place: number): Homes {
  return createStandInTownHomes(pickGround(place), PEOPLE[place] ?? OTHER_PEOPLE);
}

function buildTownWorld(): World {
  return createStandInTown(SEED, 'phone', GROUND, PEOPLE[0]);
}

function request(world: World, place: number, homes: Homes = buildHomes(place)): void {
  expect(requestTown(world, place, pickGround(place), homes), `a request for place ${place}`).toBe(true);
}

function readTownRow(world: World, town: number): number[] {
  return Array.from(world.townRecords.subarray(town * LEDGER_FIELDS, (town + 1) * LEDGER_FIELDS));
}

function buildFirstRecord(beds: number): number[] {
  const record = new Float64Array(LEDGER_FIELDS);
  fillTownRecord(beds, LARGEST_HOME, record);
  return Array.from(record);
}

// What `months` summary months make of a row at `town`, as a table of one row would.
function listLiveMonths(row: readonly number[], town: number, months: number[]): number[] {
  const rows = new Float64Array((town + 1) * LEDGER_FIELDS);
  rows.set(row, town * LEDGER_FIELDS);
  for (const month of months) stepAwayTown(rows, town, SEED, month, new Float64Array(LEDGER_FIELDS));
  return Array.from(rows.subarray(town * LEDGER_FIELDS));
}

// The day boundary of `day`, as a step runs it at the day's tick 0. The days between touch no row, so a test of the table
// can skip them.
function crossBoundary(world: World, day: number): void {
  world.globals[TICK] = day * TICKS_PER_DAY;
  runDayBoundary(world);
}

function enter(world: World, place: number, day: number, homes?: Homes): void {
  request(world, place, homes);
  crossBoundary(world, day);
}

const PAYROLL_DAY = 20;
const PLAYED_DAYS = 62;

function sumWageBill(world: World): number {
  const { firms } = world;
  let owed = 0;
  for (let f = 0; f < firms.count[0]; f++) owed += firms.employees[f] * firms.wage[f];
  return owed;
}

function computeUnemployment(world: World): number {
  const record = new Float64Array(LEDGER_FIELDS);
  foldToLedger(world, record);
  return record[LEDGER_UNEMPLOYED] / countPopulation(record);
}

// Place 1 entered by the step on `day` and played to day 62: the wage bill the first payroll owed and what it paid, and the
// highest share out of work on a day's end. The ledger is checked once at the end, since the phone tier's 10,000 wallets make
// a check a tick slow.
function playFrom(day: number): { owed: number; paid: number; peak: number } {
  const world = buildTownWorld();
  world.checks = false;
  world.globals[TICK] = day * TICKS_PER_DAY;
  request(world, 1);
  const payTick = PAYROLL_DAY * TICKS_PER_DAY;
  const played = { owed: 0, paid: 0, peak: 0 };
  while (readCurrentTick(world) < PLAYED_DAYS * TICKS_PER_DAY) {
    if (readCurrentTick(world) === payTick) played.owed = sumWageBill(world);
    step(world);
    const tick = readCurrentTick(world);
    if (tick === payTick + ECONOMY_TICKS) played.paid = world.economyScratch.stats[STAT_WAGE_BILL];
    if (tick % TICKS_PER_DAY === 0) played.peak = Math.max(played.peak, computeUnemployment(world));
  }
  expectOnlyTheLiveTownsMoney(world);
  return played;
}

// A request at each of its ticks, in a step loop as the worker runs it.
function runRequests(world: World, requests: readonly (readonly [number, number])[], toTick: number): World {
  while (readCurrentTick(world) < toTick) {
    for (const [tick, place] of requests) if (tick === readCurrentTick(world)) request(world, place);
    step(world);
  }
  return world;
}

function findFirstDifference(got: Uint8Array, want: Uint8Array): number {
  for (let i = 0; i < got.length; i++) if (got[i] !== want[i]) return i;
  return got.length === want.length ? -1 : Math.min(got.length, want.length);
}

// A record without how its cash splits between households and firms, which a spawn off a month's first day moves.
function dropCashSplit(record: readonly number[]): number[] {
  return record.map((value, field) => (field === LEDGER_HOUSEHOLD_CASH || field === LEDGER_FIRM_CASH ? 0 : value));
}

// MINT holds minus the live town's cash, and nothing else lost a cent.
function expectOnlyTheLiveTownsMoney(world: World): void {
  expect(world.cash.balance[MINT]).toBe(-sumRecordCashCents(Array.from(createFoldedRecord(world))));
  expect(checkInvariants(world.cash, world.claims)).toBe(OK);
}

describe('switchTown', () => {
  it("folds the live town into its row on the day's tick 0 and re-enters it within the month with every count and cent exact", () => {
    const world = run(buildTownWorld(), 2 * TICKS_PER_DAY);
    const left = Array.from(createFoldedRecord(world));
    request(world, 1);

    expect([world.focus[0], world.agents.count[0]]).toEqual([0, PEOPLE[0]]);
    expect(world.ground).toBe(GROUND);
    step(world);

    expect([world.focus[0], world.agents.count[0]]).toEqual([1, PEOPLE[1]]);
    expect(world.ground).toBe(SMALL_GROUND);
    expect(readTownRow(world, 0)).toEqual(left);
    expect(readTownRow(world, 1)).toEqual(buildFirstRecord(PEOPLE[1]));
    expectOnlyTheLiveTownsMoney(world);

    run(world, 4 * TICKS_PER_DAY);
    request(world, 0);
    step(world);

    expect([world.focus[0], world.agents.count[0]]).toEqual([0, PEOPLE[0]]);
    expect(world.ground).toBe(GROUND);
    // Day 4's firms hold the cash a live town has by then, which the fold on day 2 did not yet: only the split moves.
    expect(dropCashSplit(Array.from(createFoldedRecord(world)))).toEqual(dropCashSplit(left));
    expect(sumRecordCashCents(Array.from(createFoldedRecord(world)))).toBe(sumRecordCashCents(left));
    expect(Array.from(createFoldedRecord(world))[LEDGER_FIRM_CASH]).toBeGreaterThan(left[LEDGER_FIRM_CASH]);
    expect(world.cash.balance[MINT]).toBe(-sumRecordCashCents(left));
    expectOnlyTheLiveTownsMoney(world);
  });

  it('steps a town that is away over a month start by one summary month, and spawns it from that row', () => {
    const world = buildTownWorld();
    enter(world, 1, 20);
    const left = readTownRow(world, 0);
    const stepped = listLiveMonths(left, 0, [1]);
    crossBoundary(world, 21);

    expect(readTownRow(world, 0)).toEqual(stepped);
    expect(stepped).not.toEqual(left);
    // The live town runs its own economy, so its row waits.
    expect(readTownRow(world, 1)).toEqual(buildFirstRecord(PEOPLE[1]));

    enter(world, 0, 22);
    expect(dropCashSplit(Array.from(createFoldedRecord(world)))).toEqual(dropCashSplit(stepped));
    expect(sumRecordCashCents(Array.from(createFoldedRecord(world)))).toBe(sumRecordCashCents(stepped));
    expectOnlyTheLiveTownsMoney(world);
  });

  it('lets a town first entered later live the months that began before that day, and steps the one just left on a month start', () => {
    const world = buildTownWorld();
    enter(world, 2, 50);
    // Months 1 (day 21) and 2 (day 42) began before day 50.
    expect(readTownRow(world, 2)).toEqual(listLiveMonths(buildFirstRecord(OTHER_PEOPLE), 2, [1, 2]));

    const left = Array.from(createFoldedRecord(world));
    enter(world, 3, 63);
    // Month 3 begins on day 63, so place 3 meets it as the live town, and place 2, just folded, takes its step at once.
    expect(readTownRow(world, 3)).toEqual(listLiveMonths(buildFirstRecord(OTHER_PEOPLE), 3, [1, 2]));
    expect(readTownRow(world, 2)).toEqual(listLiveMonths(left, 2, [3]));
    expectOnlyTheLiveTownsMoney(world);
  });

  it('steps no town on day 0, which begins month 0', () => {
    const world = buildTownWorld();
    const left = Array.from(createFoldedRecord(world));
    enter(world, 1, 0);

    expect(readTownRow(world, 0)).toEqual(left);
  });

  it("makes the month's plans and the firms' demand so far at once off a month's first day, and leaves both to the economy on one", () => {
    const world = buildTownWorld();
    const sum = (column: Int32Array, count: number): number => column.subarray(0, count).reduce((total, value) => total + value, 0);
    const sumPlannedUnits = (): number => sum(world.agents.plannedUnits, world.agents.count[0]);
    const sumDemand = (): number => sum(world.firms.demand, world.firms.count[0]);
    expect([sumPlannedUnits(), sumDemand()]).toEqual([0, 0]);

    enter(world, 1, 5);
    const { firms } = world;
    const wrong: number[] = [];
    for (let f = 0; f < firms.count[0]; f++) if (firms.demand[f] !== Math.floor((firms.lastDemand[f] * 5) / 21)) wrong.push(f);
    expect(sumPlannedUnits()).toBeGreaterThan(0);
    expect(sumDemand()).toBeGreaterThan(0);
    expect(wrong).toEqual([]);

    enter(world, 0, 21);
    expect([sumPlannedUnits(), sumDemand()]).toEqual([0, 0]);
  });

  it("moves the month so far's share of the wage bill from the households to the firms of a town that spawns mid-month", () => {
    const world = buildTownWorld();
    const first = buildFirstRecord(PEOPLE[1]);
    const moved = Math.floor((first[LEDGER_EMPLOYED] * first[LEDGER_WAGE] * 15) / 21);
    enter(world, 1, 15);
    const got = Array.from(createFoldedRecord(world));

    expect(moved).toBeGreaterThan(0);
    expect(got[LEDGER_FIRM_CASH]).toBe(first[LEDGER_FIRM_CASH] + moved);
    expect(got[LEDGER_HOUSEHOLD_CASH]).toBe(first[LEDGER_HOUSEHOLD_CASH] - moved);
    expect(dropCashSplit(got)).toEqual(dropCashSplit(first));
    expectOnlyTheLiveTownsMoney(world);
  });

  it('stops at the cash a town holds, and leaves firms that already hold more as they are', () => {
    const poor = buildFirstRecord(OTHER_PEOPLE);
    [poor[LEDGER_HOUSEHOLD_CASH], poor[LEDGER_FIRM_CASH]] = [1_000, 5_000];
    const flush = buildFirstRecord(OTHER_PEOPLE);
    [flush[LEDGER_HOUSEHOLD_CASH], flush[LEDGER_FIRM_CASH]] = [30_000_000, 60_000_000];
    const world = buildTownWorld();
    world.townRecords.set(poor, 2 * LEDGER_FIELDS);
    world.townRecords.set(flush, 3 * LEDGER_FIELDS);
    const listCash = (): number[] => [Array.from(createFoldedRecord(world))[LEDGER_HOUSEHOLD_CASH], Array.from(createFoldedRecord(world))[LEDGER_FIRM_CASH]];

    enter(world, 2, 15);
    expect(listCash()).toEqual([0, 6_000]);
    enter(world, 3, 16);
    expect(listCash()).toEqual([30_000_000, 60_000_000]);
    expectOnlyTheLiveTownsMoney(world);
  });

  it("covers a mid-month spawn's first payroll, and holds its unemployment under a day-0 spawn's peak", () => {
    const early = playFrom(0);
    const late = playFrom(15);

    expect(early.paid / early.owed).toBeGreaterThan(0.99);
    expect(late.paid / late.owed).toBeGreaterThan(0.99);
    expect(late.peak).toBeLessThan(early.peak + 0.01);
  });

  it('empties a town to a new world\'s layout, so a switched-in town is the one a fresh world spawns', () => {
    const world = run(buildTownWorld(), 3 * TICKS_PER_DAY);
    enter(world, 1, 21);

    const fresh = layoutWorld(SEED, 'phone', TIER_AGENTS.phone, TIER_MEMORY_BYTES.phone, SMALL_GROUND);
    seatTown(fresh, Float64Array.from(buildFirstRecord(PEOPLE[1])), buildHomes(1), 1, 21);

    expect(findFirstDifference(world.agentBytes, fresh.agentBytes)).toBe(-1);
    expect(findFirstDifference(world.economyBytes, fresh.economyBytes)).toBe(-1);
    expect(Array.from(world.cash.balance)).toEqual(Array.from(fresh.cash.balance));
  });

  it("trims a folded row's households to the fit under the day's key, so a re-entry never throws", () => {
    const village = createHomes([4, 4, 6, 6, 6].map((capacity, i) => ({ doorX: i, doorY: 0, capacity })));
    const row = new Float64Array(LEDGER_FIELDS);
    scaleRecord(CITY_RECORD, 26, row);
    row.set([1, 3, 3, 1, 0, 1], LEDGER_HOUSEHOLDS);
    // These households seat under most keys and not under all; the first day whose key trims them is the test's.
    let day = 1;
    const trimmed = new Float64Array(LEDGER_FIELDS);
    do {
      trimmed.set(row);
      fitHouseholds(trimmed, village, SEED, draw2(SEED, SPAWN_DRAW, 1, day));
    } while (trimmed.join() === row.join() && ++day < 200);
    expect(day).toBeLessThan(200);

    const world = buildTownWorld();
    world.townRecords.set(row, LEDGER_FIELDS);
    enter(world, 1, day, village);

    const got = Array.from(createFoldedRecord(world));
    expect(countPopulation(Float64Array.from(got))).toBe(26);
    expect(dropCashSplit(got)).toEqual(dropCashSplit(Array.from(trimmed)));
  });

  it("checks the request's homes before it folds, so beds that fall short throw with the live town and every row as they were", () => {
    const world = buildTownWorld();
    enter(world, 1, 3);
    request(world, 0);
    // Place 0 folded 1,000 people, and these homes have 300 beds.
    world.request.homes = buildHomes(2);
    world.globals[TICK] = 4 * TICKS_PER_DAY;
    const hash = hashState(world);
    const table = Array.from(world.townRecords);

    expect(() => crossBoundary(world, 4)).toThrow(RangeError);
    expect(hashState(world)).toBe(hash);
    expect(Array.from(world.townRecords)).toEqual(table);
    expect([world.focus[0], world.agents.count[0], world.focus[1]]).toEqual([1, PEOPLE[1], NO_PLACE]);
    expectOnlyTheLiveTownsMoney(world);
  });

  it("lands a request logged at a day's tick 5 on the next tick 0, and a twin replaying the log reaches the same hash at tick 3,000", () => {
    const requests: [number, number][] = [
      [5, 1],
      [2_000, 0],
    ];
    const world = buildTownWorld();
    runRequests(world, requests, TICKS_PER_DAY);
    expect([world.focus[0], world.agents.count[0]]).toEqual([0, PEOPLE[0]]);
    runRequests(world, requests, TICKS_PER_DAY + 1);
    expect([world.focus[0], world.agents.count[0]]).toEqual([1, PEOPLE[1]]);
    runRequests(world, requests, 3_000);

    const log = world.inputs;
    const logged = Array.from({ length: log.cursor[0] }, (_, n): [number, number] => [log.tick[n], log.a[n]]);
    expect(logged).toEqual(requests);
    const twin = runRequests(buildTownWorld(), logged, 3_000);
    expect(hashState(twin)).toBe(hashState(world));
    expect(hashState(runRequests(buildTownWorld(), [], 3_000))).not.toBe(hashState(world));
  });
});

describe('requestTown', () => {
  it('refuses what a switch could not spawn, logs nothing, and lets a request for the live town switch nothing', () => {
    const world = buildTownWorld();
    const tiny = createHomes([{ doorX: 1, doorY: 1, capacity: SUPPLIERS - 1 }]);
    const plain = createWorld(SEED, 'phone');
    const refused = [
      requestTown(world, MAX_TOWNS, GROUND, buildHomes(2)),
      requestTown(world, -1, GROUND, buildHomes(2)),
      requestTown(world, 1.5, GROUND, buildHomes(2)),
      requestTown(world, 1, GROUND, tiny),
      requestTown(plain, 1, GROUND, buildHomes(2)),
    ];
    expect(refused).toEqual([false, false, false, false, false]);
    expect([world.inputs.cursor[0], plain.inputs.cursor[0]]).toEqual([0, 0]);

    const where = Array.from(world.agents.x.subarray(0, PEOPLE[0]));
    enter(world, 0, 1);
    expect(world.inputs.cursor[0]).toBe(1);
    expect(Array.from(world.agents.x.subarray(0, PEOPLE[0]))).toEqual(where);
    expect(readTownRow(world, 0).every((field) => field === 0)).toBe(true);
  });

  it('refuses a return into fewer beds than the town folded people, which would fold the live town and then throw', () => {
    const world = buildTownWorld();
    enter(world, 1, 3);
    const left = readTownRow(world, 0);
    const hash = hashState(world);
    const table = Array.from(world.townRecords);
    const logged = world.inputs.cursor[0];

    // Place 0 holds 1,000 people, as a ?tier= start's crowd would in the homes of Highcourt's 2,688 beds.
    expect(requestTown(world, 0, GROUND, buildHomes(2))).toBe(false);
    expect([hashState(world), world.inputs.cursor[0], world.focus[1]]).toEqual([hash, logged, NO_PLACE]);
    expect(Array.from(world.townRecords)).toEqual(table);
    crossBoundary(world, 4);
    expect([world.focus[0], world.agents.count[0]]).toEqual([1, PEOPLE[1]]);

    enter(world, 0, 5);
    expect([world.focus[0], world.agents.count[0]]).toEqual([0, PEOPLE[0]]);
    expect(readTownRow(world, 0)).toEqual(left);
  });
});

describe('the ledger table in the state', () => {
  it('is hashed once a town has switched, with its live place, and a checkpoint carries it', () => {
    const world = buildTownWorld();
    enter(world, 1, 3);
    const hash = hashState(world);
    const bytes = new Uint8Array(world.arena.memory.buffer);
    const employedAt = world.townRecords.byteOffset + LEDGER_EMPLOYED * Float64Array.BYTES_PER_ELEMENT;
    const unvisitedPriceAt = world.townRecords.byteOffset + (4 * LEDGER_FIELDS + LEDGER_PRICE) * Float64Array.BYTES_PER_ELEMENT;

    bytes[employedAt + 1] ^= 1;
    expect(hashState(world)).not.toBe(hash);
    bytes[employedAt + 1] ^= 1;
    world.focus[0] = 7;
    expect(hashState(world)).not.toBe(hash);
    world.focus[0] = 1;
    // A row with no people is unvisited, and the hash leaves it out.
    bytes[unvisitedPriceAt + 1] ^= 1;
    expect(hashState(world)).toBe(hash);

    const restored = restoreWorld(SEED, 'phone', takeCheckpoint(world), world.ground);
    expect(hashState(restored)).toBe(hash);
    expect(readTownRow(restored, 0)).toEqual(readTownRow(world, 0));
    expect(restored.focus[0]).toBe(1);
  });
});

describe('the pending switch in the arena', () => {
  // A request waits at tick 300, and a checkpoint of the world is restored, with the live town's ground as a restore has it.
  function buildRestoredWithRequest(): { original: World; restored: World } {
    const original = run(buildTownWorld(), 300);
    request(original, 1);
    return { original, restored: restoreWorld(SEED, 'phone', takeCheckpoint(original), original.ground) };
  }

  it('is carried by a checkpoint, and a restored world with its ground and homes attached reaches the same hash at the boundary', () => {
    const { original, restored } = buildRestoredWithRequest();
    expect([original.focus[1], restored.focus[1]]).toEqual([1, 1]);
    attachTown(restored, 1, SMALL_GROUND, buildHomes(1), NO_SHOPS);

    run(original, TICKS_PER_DAY + 1);
    run(restored, TICKS_PER_DAY + 1);

    expect([restored.focus[0], restored.focus[1], restored.agents.count[0]]).toEqual([1, NO_PLACE, PEOPLE[1]]);
    expect(hashState(restored)).toBe(hashState(original));
  });

  it('makes a boundary throw when nothing is attached for the pending place, with the live town as it was', () => {
    const { restored } = buildRestoredWithRequest();
    run(restored, TICKS_PER_DAY);
    const hash = hashState(restored);

    expect(() => step(restored)).toThrow(RangeError);
    expect(hashState(restored)).toBe(hash);
    expect([restored.focus[0], restored.focus[1], restored.agents.count[0]]).toEqual([0, NO_PLACE, PEOPLE[0]]);
    expectOnlyTheLiveTownsMoney(restored);
  });
});
