import { describe, expect, it } from 'vitest';
import { logFocus, logInput, logLayoffs } from '../src/day/day.ts';
import { CITY } from '../src/economy/city.ts';
import { ECONOMY_TICKS, runEconomyDay } from '../src/economy/economy.ts';
import { STAT_FIRINGS } from '../src/economy/stats.ts';
import { TICKS_PER_DAY } from '../src/time/calendar.ts';
import { INPUT_CAPACITY, INPUT_FOCUS } from '../src/world/inputs.ts';
import { step } from '../src/step/step.ts';
import { takeCheckpoint, restoreWorld, hashState } from '../src/world/checkpoint.ts';
import { DAY_LAYOFFS, createWorld, readCurrentTick, type World } from '../src/world/world.ts';
import { run } from './run.ts';
import { buildStandInTown } from './town.ts';

describe('the day boundary', () => {
  it('applies an input at the next day boundary, once', () => {
    const world = run(createWorld(42, 'phone'), 300);
    expect(world.focus[0]).toBe(-1);
    expect(logFocus(world, 3)).toBe(true);
    const log = world.inputs;
    expect([log.tick[0], log.kind[0], log.a[0], log.b[0]]).toEqual([300, INPUT_FOCUS, 3, 0]);

    run(world, 1_440);
    expect(world.focus[0]).toBe(-1);
    step(world);
    expect(world.focus[0]).toBe(3);
    world.focus[0] = -1; // a reapplied input would set it back to 3
    run(world, 2_881);
    expect(world.focus[0]).toBe(-1);
    expect(Array.from(log.cursor)).toEqual([1, 1]);

    const late = run(createWorld(42, 'phone'), 1_440);
    logFocus(late, 7);
    step(late);
    expect(late.focus[0]).toBe(7);
  });

  it('leaves the replay hash unchanged when a focus change touches nothing', () => {
    const plain = createWorld(42, 'phone');
    const watched = createWorld(42, 'phone');
    const focusAt = new Map([
      [300, 0],
      [2_000, 7],
    ]);
    for (const tick of [1_440, 1_441, 2_880, 2_881, 3_000]) {
      while (readCurrentTick(watched) < tick) {
        const settlement = focusAt.get(readCurrentTick(watched));
        if (settlement !== undefined) logFocus(watched, settlement);
        step(watched);
      }
      expect(hashState(watched), `tick ${tick}`).toBe(hashState(run(plain, tick)));
    }
    expect([watched.focus[0], watched.inputs.cursor[0]]).toEqual([7, 2]);
    expect([plain.focus[0], plain.inputs.cursor[0]]).toEqual([-1, 0]);
  });

  it('carries pending inputs through a checkpoint', () => {
    const original = run(createWorld(42, 'phone'), 300);
    logFocus(original, 5);
    run(original, 400);
    const restored = restoreWorld(42, 'phone', takeCheckpoint(original));
    expect(Array.from(restored.inputs.cursor)).toEqual([1, 0]);
    run(original, 1_441);
    run(restored, 1_441);
    expect(restored.focus[0]).toBe(5);
    expect(restored.focus[0]).toBe(original.focus[0]);

    const edge = run(createWorld(42, 'phone'), 1_440);
    logFocus(edge, 6);
    const resumed = restoreWorld(42, 'phone', takeCheckpoint(edge));
    step(resumed);
    expect([resumed.focus[0], ...resumed.inputs.cursor]).toEqual([6, 1, 1]);
  });

  it("refuses an input past the log's capacity", () => {
    const world = createWorld(42, 'phone');
    let accepted = 0;
    for (let n = 0; n < 4_096; n++) if (logInput(world, INPUT_FOCUS, n % 8, 0)) accepted++;
    expect(accepted).toBe(INPUT_CAPACITY);
    expect(logInput(world, INPUT_FOCUS, 0, 0)).toBe(false);
    expect(world.inputs.cursor[0]).toBe(4_096);
  });
});

const SEED = 42;
const LAID_OFF = 50;
const END_TICK = 3_000;
const MAX_INT32 = 2_147_483_647;

function listEmployers(world: World): number[] {
  return Array.from(world.agents.employer.subarray(0, world.agents.count[0]));
}

function countEmployed(world: World): number {
  let employed = 0;
  for (const employer of listEmployers(world)) if (employer >= 0) employed++;
  return employed;
}

// The slot the boundary sums into, and the layoffs the day's economy has fired so far.
function readLayoffs(world: World): number[] {
  return [world.globals[DAY_LAYOFFS], world.economyScratch.stats[STAT_FIRINGS]];
}

describe('the layoffs input', () => {
  it("fires a logged 50 at the next day's start, as runEconomyDay's shock does", () => {
    const world = run(buildStandInTown(), 300);
    const employed = countEmployed(world);
    expect(logLayoffs(world, LAID_OFF)).toBe(true);

    run(world, TICKS_PER_DAY);
    expect(readLayoffs(world)).toEqual([0, 0]);
    expect(countEmployed(world)).toBe(employed);

    step(world);
    expect(readLayoffs(world)).toEqual([LAID_OFF, LAID_OFF]);
    expect(countEmployed(world)).toBe(employed - LAID_OFF);

    run(world, TICKS_PER_DAY + ECONOMY_TICKS);
    const twin = buildStandInTown();
    runEconomyDay(twin, CITY, 0);
    runEconomyDay(twin, CITY, 1, LAID_OFF);
    expect(listEmployers(world)).toEqual(listEmployers(twin));

    run(world, 2 * TICKS_PER_DAY + 1);
    expect(readLayoffs(world)).toEqual([0, 0]);
  });

  it("holds layoffs logged inside a day's economy window for the next day, and adds them up", () => {
    const world = run(buildStandInTown(), TICKS_PER_DAY + 5);
    const employed = countEmployed(world);
    expect(logLayoffs(world, 30)).toBe(true);
    run(world, TICKS_PER_DAY + 700);
    expect(logLayoffs(world, 20)).toBe(true);

    run(world, 2 * TICKS_PER_DAY);
    expect(readLayoffs(world)).toEqual([0, 0]);
    expect(countEmployed(world)).toBe(employed);

    step(world);
    expect(readLayoffs(world)).toEqual([LAID_OFF, LAID_OFF]);
    expect(countEmployed(world)).toBe(employed - LAID_OFF);
  });

  it('refuses a count under 1 or past the int32 range, and clamps a day\'s sum at the largest int32', () => {
    const world = createWorld(SEED, 'phone');
    for (const people of [0, -50, MAX_INT32 + 1]) expect(logLayoffs(world, people), `${people}`).toBe(false);
    expect(world.inputs.cursor[0]).toBe(0);

    const accepted = [2_000_000_000, 2_000_000_000, 7].map((people) => logLayoffs(world, people));
    expect(accepted).toEqual([true, true, true]);
    step(world);
    expect(world.globals[DAY_LAYOFFS]).toBe(MAX_INT32);
  });

  it('reaches the same hash from a checkpoint taken with a layoff pending or after it fired', () => {
    const whole = run(buildStandInTown(), 300);
    logLayoffs(whole, LAID_OFF);
    const pending = takeCheckpoint(run(whole, 800));
    const fired = takeCheckpoint(run(whole, TICKS_PER_DAY + 5));
    run(whole, END_TICK);

    for (const state of [pending, fired]) {
      expect(hashState(run(restoreWorld(SEED, 'phone', state), END_TICK))).toBe(hashState(whole));
    }
    expect(hashState(whole)).not.toBe(hashState(run(buildStandInTown(), END_TICK)));
  });
});
