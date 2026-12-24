import { DAYS_PER_MONTH, getDayOfMonth, type Tier } from '@nomos/sim-core';

// Reference-machine ms a tick: a mean row gates the day's average tick, a max row its worst (R6).
export interface BudgetRow {
  readonly system: string;
  readonly reduce: 'mean' | 'max';
  readonly rmMs: Readonly<Record<string, number>>;
}

// Desktop comes first: with sim-core's tier key order, these fractions would widen its small-integer fields to doubles
// and deoptimize what warmUp compiled, so the allocation gate would measure cold code.
export const BUDGET_ROWS: readonly BudgetRow[] = [
  { system: 'move', reduce: 'mean', rmMs: { desktop: 0.8, phone: 0.1, 'phone-plus': 0.25 } },
  { system: 'day', reduce: 'max', rmMs: { desktop: 0.35, phone: 0.35, 'phone-plus': 0.35 } },
  // The owner raised the 100k row from 0.3 ms to 0.6 ms out of the tick's slack on 8 October 2026.
  { system: 'snapshot', reduce: 'mean', rmMs: { desktop: 0.6, phone: 0.1, 'phone-plus': 0.2 } },
];

// No budget (owner, 10 October 2026): slicing shopping for 100k waits for M6 (M2.2b Ruling 2).
export const ECONOMY_SYSTEM = 'economy';

// In ms to spawn 100k people, not per tick, so it stays out of BUDGET_ROWS, which sampleTier times at every tier.
// Measured 33.2 ms (fastest of 9, Node 24.18, Windows), rounded up to 5 ms; M9 spawns only districts in view, never 100k at once.
export const SPAWN_ROW: BudgetRow = { system: 'spawn', reduce: 'mean', rmMs: { desktop: 35 } };

export const TIERS: readonly Tier[] = ['phone', 'phone-plus', 'desktop'];

// Medians drifted 10.8% between runs on a shared machine, so the gate judges the fastest of at least 9 samples (R5).
export const MIN_SAMPLES = 9;
export const TOLERANCE = 0.1;

// The two month-edge days run every economy system but day 111's year record (M2.2b's review).
export const ALLOCATION_DAYS: readonly number[] = [1, DAYS_PER_MONTH - 1, DAYS_PER_MONTH];

// Day 4: while V8 compiles the life system, days 1 to 3 took 3 to 18 KB of the young generation, and day 4 on 3 to 6 KB,
// the stats call's 3 KB included (Node 24.18.0 on Windows, 5 runs, load not recorded).
export const STREET_ALLOCATION_DAYS: readonly number[] = [4];

// The allocation gate's limit beside its zero scavenges (R5).
export const MAX_HEAP_GROWTH_BYTES_PER_TICK = 65_536;

// A day with nothing planted read about 3 KB, and with one new Array(8) a tick about 170 KB (M0.6's review).
export const MAX_YOUNG_BYTES_PER_DAY = 16_384;

export interface AllocationLimit {
  readonly scavenges: number;
  readonly youngBytes: number;
}

// Interim until M6 (coordinator, 11 October 2026), as V8 runs month systems cold and boxes numbers. Node 24.18 read at
// most 0.82 MB and a scavenge on the last day, 177 KB on the first; limits add a third, rounded up to 64 KiB and a scavenge.
const PLAIN_DAY: AllocationLimit = { scavenges: 0, youngBytes: MAX_YOUNG_BYTES_PER_DAY };
const MONTH_END: AllocationLimit = { scavenges: 2, youngBytes: 1_114_112 };
const MONTH_START: AllocationLimit = { scavenges: 0, youngBytes: 262_144 };

export function pickAllocationLimit(day: number): AllocationLimit {
  const dayInMonth = getDayOfMonth(day);
  if (dayInMonth === DAYS_PER_MONTH - 1) return MONTH_END;
  if (dayInMonth === 0) return MONTH_START;
  return PLAIN_DAY;
}
