import { describe, expect, it } from 'vitest';
import { CITY } from '../src/economy/city.ts';
import { ECONOMY_TICKS, runEconomyDay, runEconomySystem } from '../src/economy/economy.ts';
import { STAT_SALES_UNITS } from '../src/economy/stats.ts';
import { DAYS_PER_MONTH, DAYS_PER_YEAR, TICKS_PER_DAY } from '../src/time/calendar.ts';
import { takeCheckpoint, restoreWorld, hashState } from '../src/world/checkpoint.ts';
import { standInGround } from '../src/world/ground.ts';
import { readCurrentTick, type World } from '../src/world/world.ts';
import { run } from './run.ts';
import { buildStandInTown } from './town.ts';

const SEED = 42;
// Six ticks in, on a month's first day: the day is open, the food has spoiled, and the wages, the firms and both searches
// have run. The consumption plans are next.
const SIXTH_TICK = 6;
const CHECKPOINT_END_TICK = 3_000;

function copyColumns(store: object, count: number, skip: readonly string[]): Record<string, number[]> {
  const columns: Record<string, number[]> = {};
  for (const [name, column] of Object.entries(store)) {
    if (ArrayBuffer.isView(column) && !skip.includes(name)) columns[name] = Array.from((column as Float64Array).subarray(0, count));
  }
  return columns;
}

// The books the economy writes: each person's employer, every balance, every firm column and the day's stats row.
function copyBooks(world: World): Record<string, number[]> {
  const { agents, cash, firms, economyScratch } = world;
  return {
    employer: Array.from(agents.employer.subarray(0, agents.count[0])),
    balance: Array.from(cash.balance.subarray(0, cash.accounts)),
    stats: Array.from(economyScratch.stats),
    ...copyColumns(firms, firms.count[0], ['count']),
  };
}

describe('the economy in the step', () => {
  it('equals runEconomyDay on a twin after 21 days, in employers, wallets, firms and stats', () => {
    const ticked = run(buildStandInTown(), DAYS_PER_MONTH * TICKS_PER_DAY);
    const twin = buildStandInTown();
    for (let day = 0; day < DAYS_PER_MONTH; day++) runEconomyDay(twin, CITY, day);

    expect(copyBooks(ticked)).toEqual(copyBooks(twin));
    expect(copyBooks(twin)).not.toEqual(copyBooks(buildStandInTown()));
  });

  it('runs one system a tick, shopping on the 9th, and nothing after the 20th', () => {
    const world = buildStandInTown();
    expect(ECONOMY_TICKS).toBe(20);

    run(world, 8);
    expect(world.economyScratch.stats[STAT_SALES_UNITS]).toBe(0);
    run(world, 9);
    expect(world.economyScratch.stats[STAT_SALES_UNITS]).toBeGreaterThan(0);

    run(world, ECONOMY_TICKS);
    const afterWindow = copyBooks(world);
    run(world, TICKS_PER_DAY - 1);
    expect(copyBooks(world)).toEqual(afterWindow);
  });

  it("runs the year record as the 20th system on a year's last day only, and no system past it", () => {
    const world = buildStandInTown();
    const { yearEmployer } = world.economyScratch;
    const people = world.agents.count[0];
    const listRecorded = (): number[] => Array.from(yearEmployer.subarray(0, people));
    const unrecorded = listRecorded();

    runEconomySystem(world, CITY, DAYS_PER_YEAR - 2, ECONOMY_TICKS - 1, 0);
    expect(listRecorded()).toEqual(unrecorded);
    runEconomySystem(world, CITY, DAYS_PER_YEAR - 1, ECONOMY_TICKS, 0);
    expect(listRecorded()).toEqual(unrecorded);

    runEconomySystem(world, CITY, DAYS_PER_YEAR - 1, ECONOMY_TICKS - 1, 0);
    expect(listRecorded()).toEqual(Array.from(world.agents.employer.subarray(0, people)));
    expect(listRecorded()).not.toEqual(unrecorded);
  });

  it('reaches the same hash at tick 3,000 from a checkpoint taken six ticks into the day, before the plans', () => {
    const whole = run(buildStandInTown(), CHECKPOINT_END_TICK);
    const early = run(buildStandInTown(), SIXTH_TICK);
    const restored = restoreWorld(SEED, 'phone', takeCheckpoint(early), standInGround());

    expect(readCurrentTick(restored)).toBe(SIXTH_TICK);
    expect(hashState(run(restored, CHECKPOINT_END_TICK))).toBe(hashState(whole));
    expect(hashState(whole)).not.toBe(hashState(early));
  });
});
