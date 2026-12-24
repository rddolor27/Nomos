import {
  SYSTEM_NAMES,
  TICKS_PER_DAY,
  TIER_AGENTS,
  createStandInTown,
  standInGround,
  step,
  warmUp,
  type SystemTimer,
  type Tier,
  type World,
} from '@nomos/sim-core';
import { createSnapshotPool, takeView, writeSnapshot } from '@nomos/sim-protocol';
import { BUDGET_ROWS, ECONOMY_SYSTEM } from './budgets.ts';
import { createStreetTown } from './street-town.ts';

export const BENCH_SEED = 42;
// Named apart from sim-core's WARM_DAYS (40), which warmUp runs on a throwaway world.
export const BENCH_WARM_DAYS = 1;
export const SAMPLE_DAYS = 9;

// The step's systems in SystemTimer order, then the snapshot, which the worker writes after each step.
const SLOTS: readonly string[] = [...SYSTEM_NAMES, 'snapshot'];
const SNAPSHOT_SLOT = SYSTEM_NAMES.length;

export interface BenchWorld {
  readonly world: World;
  readonly view: Uint32Array;
}

export function createBenchWorld(tier: Tier): BenchWorld {
  warmUp();
  return wrapBenchWorld(createStandInTown(BENCH_SEED, tier, standInGround(), TIER_AGENTS[tier]));
}

// Only the allocation gate uses the street path so far, as the budget rows hold no street figures yet.
export function createStreetBenchWorld(tier: Tier): BenchWorld {
  warmUp();
  return wrapBenchWorld(createStreetTown(BENCH_SEED, tier));
}

function wrapBenchWorld(world: World): BenchWorld {
  world.checks = false;
  const view = takeView(createSnapshotPool(world.agents.capacity));
  if (view === null) throw new Error('a new snapshot pool has no free view');
  return { world, view };
}

export function sampleTier(tier: Tier, days: number, now: () => number): Record<string, Float64Array> {
  const { world, view } = createBenchWorld(tier);
  const totalMs = new Float64Array(SLOTS.length);
  const worstMs = new Float64Array(SLOTS.length);
  let lapStartMs = 0;
  const timer: SystemTimer = {
    recordLap(slot: number): void {
      const endMs = now();
      totalMs[slot] += endMs - lapStartMs;
      worstMs[slot] = Math.max(worstMs[slot], endMs - lapStartMs);
      lapStartMs = endMs;
    },
  };
  const samples: Record<string, Float64Array> = {};
  for (const row of BUDGET_ROWS) samples[row.system] = new Float64Array(days);
  samples[ECONOMY_SYSTEM] = new Float64Array(days);
  // The warm days are timed like the rest and dropped, so the timer's path is compiled before the first sample.
  for (let day = -BENCH_WARM_DAYS; day < days; day++) {
    totalMs.fill(0);
    worstMs.fill(0);
    for (let tick = 0; tick < TICKS_PER_DAY; tick++) {
      lapStartMs = now();
      step(world, timer);
      lapStartMs = now();
      writeSnapshot(world, view);
      timer.recordLap(SNAPSHOT_SLOT);
    }
    if (day >= 0) recordDay(samples, day, totalMs, worstMs);
  }
  return samples;
}

function recordDay(
  samples: Record<string, Float64Array>,
  day: number,
  totalMs: Float64Array,
  worstMs: Float64Array,
): void {
  for (const row of BUDGET_ROWS) {
    const slot = SLOTS.indexOf(row.system);
    samples[row.system][day] = row.reduce === 'mean' ? totalMs[slot] / TICKS_PER_DAY : worstMs[slot];
  }
  samples[ECONOMY_SYSTEM][day] = worstMs[SLOTS.indexOf(ECONOMY_SYSTEM)];
}
