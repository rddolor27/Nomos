import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { DAYS_PER_MONTH, FIRST_WALKING, TICKS_PER_DAY, TIER_AGENTS, getDayOfMonth } from '@nomos/sim-core';
import { describe, expect, it } from 'vitest';
import { measureAllocationWindow, runTicks } from '../src/compute/allocation.ts';
import {
  ALLOCATION_DAYS,
  MAX_HEAP_GROWTH_BYTES_PER_TICK,
  MAX_YOUNG_BYTES_PER_DAY,
  STREET_ALLOCATION_DAYS,
  pickAllocationLimit,
} from '../src/compute/budgets.ts';
import { BENCH_WARM_DAYS, createBenchWorld, createStreetBenchWorld, type BenchWorld } from '../src/compute/sample.ts';

// Vitest runs without --expose-gc, so the tests expose gc themselves. Each window then starts from a full collection,
// as the CLI's does, so no scavenge left due by earlier work can land in it.
setFlagsFromString('--expose-gc');
globalThis.gc ??= runInNewContext('gc');

function warmPhoneWorld(create: typeof createBenchWorld = createBenchWorld, warmDays = BENCH_WARM_DAYS): BenchWorld {
  const bench = create('phone');
  runTicks(bench.world, warmDays * TICKS_PER_DAY, bench.view);
  return bench;
}

// Each test steps two 10,000-agent days, the street one five, and waits a second for late GC reports.
describe('the allocation window', { timeout: 120_000 }, () => {
  it('sees no scavenge in a day of phone ticks', async () => {
    const { world, view } = warmPhoneWorld();
    const { scavenges, youngBytes, heapGrowthPerTick } = await measureAllocationWindow(world, TICKS_PER_DAY, view);
    expect(scavenges).toBe(0);
    expect(youngBytes).toBeLessThanOrEqual(MAX_YOUNG_BYTES_PER_DAY);
    expect(heapGrowthPerTick).toBeLessThan(MAX_HEAP_GROWTH_BYTES_PER_TICK);
  });

  // The stand-in town has no shops, so it never runs the street path: this world is the one that does, warmed up to its gate day.
  it('sees no scavenge in a day of phone ticks with the crowd on its errands', async () => {
    const { world, view } = warmPhoneWorld(createStreetBenchWorld, STREET_ALLOCATION_DAYS[0]);
    const { scavenges, youngBytes, heapGrowthPerTick } = await measureAllocationWindow(world, TICKS_PER_DAY, view);
    expect(scavenges).toBe(0);
    expect(youngBytes).toBeLessThanOrEqual(MAX_YOUNG_BYTES_PER_DAY);
    expect(heapGrowthPerTick).toBeLessThan(MAX_HEAP_GROWTH_BYTES_PER_TICK);
  });

  it('has most of the street world walking at half past seven', () => {
    const { world, view } = createStreetBenchWorld('phone');
    runTicks(world, 450, view);
    let walking = 0;
    for (let blob = 0; blob < world.agents.count[0]; blob++) walking += world.errands.phase[blob] >= FIRST_WALKING ? 1 : 0;
    expect(walking).toBeGreaterThan(TIER_AGENTS.phone / 2);
  });

  it('counts a planted allocator', async () => {
    const { world, view } = warmPhoneWorld();
    const kept: unknown[] = [];
    const { scavenges } = await measureAllocationWindow(world, TICKS_PER_DAY, view, () => {
      kept[0] = new Array(10_000);
    });
    expect(scavenges).toBeGreaterThan(0);
  });

  // A warmed young generation absorbs this whole day of garbage, so only the bytes in use show it.
  it('counts a planted allocator too small for a scavenge', async () => {
    const { world, view } = warmPhoneWorld();
    const kept: unknown[] = [];
    const { scavenges, youngBytes } = await measureAllocationWindow(world, TICKS_PER_DAY, view, () => {
      kept[0] = new Array(8);
    });
    expect(scavenges).toBe(0);
    expect(youngBytes).toBeGreaterThan(MAX_YOUNG_BYTES_PER_DAY);
  });
});

// A plain day runs 6 of the economy's 20 systems. A month's last day adds the 7 month-end systems and the month record, and
// its next day the 5 month-start systems, so the gate needs both.
describe('the allocation days', () => {
  it('are a plain day, a month end and the next month start', () => {
    expect(ALLOCATION_DAYS).toEqual([1, 20, 21]);
    expect(ALLOCATION_DAYS.map((day) => getDayOfMonth(day))).toEqual([1, DAYS_PER_MONTH - 1, 0]);
  });

  it('come in order and after the warm days, which the gate walks through once', () => {
    expect(ALLOCATION_DAYS[0]).toBeGreaterThanOrEqual(BENCH_WARM_DAYS);
    expect(ALLOCATION_DAYS.every((day, i) => i === 0 || day > ALLOCATION_DAYS[i - 1])).toBe(true);
  });

  it('give the street world one plain workday after its warm days', () => {
    expect(STREET_ALLOCATION_DAYS).toEqual([4]);
    expect(STREET_ALLOCATION_DAYS[0]).toBeGreaterThanOrEqual(BENCH_WARM_DAYS);
    expect(pickAllocationLimit(STREET_ALLOCATION_DAYS[0])).toEqual({ scavenges: 0, youngBytes: MAX_YOUNG_BYTES_PER_DAY });
  });
});

// A plain day keeps the strict limit. The once-a-month systems box numbers in V8's cold tiers, so their two days have an
// interim allowance until M6 (coordinator, 11 October 2026).
describe('the allocation limits', () => {
  it('give a plain day 16 KiB and no scavenge, and a month end and start their allowance', () => {
    expect(pickAllocationLimit(1)).toEqual({ scavenges: 0, youngBytes: MAX_YOUNG_BYTES_PER_DAY });
    expect(pickAllocationLimit(20)).toEqual({ scavenges: 2, youngBytes: 1_114_112 });
    expect(pickAllocationLimit(21)).toEqual({ scavenges: 0, youngBytes: 262_144 });
  });

  it('follow the day of the month, so day 0 starts a month and day 41 ends one', () => {
    expect(pickAllocationLimit(0)).toBe(pickAllocationLimit(21));
    expect(pickAllocationLimit(41)).toBe(pickAllocationLimit(20));
    expect(pickAllocationLimit(40)).toBe(pickAllocationLimit(1));
  });
});
