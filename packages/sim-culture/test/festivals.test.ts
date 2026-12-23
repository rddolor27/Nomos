import { DAYS_PER_YEAR } from '@nomos/sim-core/kernels';
import { describe, expect, it } from 'vitest';
import { STAND_IN_FESTIVAL_DAYS, isFestivalToday } from '../src/index.ts';

const SEED = 42;
const YEARS = 20;
const UIDS = [1, 2, 3, 4];

function listFestivalDays(uid: number, years: number): number[] {
  const days: number[] = [];
  for (let day = 0; day < years * DAYS_PER_YEAR; day++) if (isFestivalToday(SEED, uid, day)) days.push(day);
  return days;
}

describe('the stand-in festival calendar', () => {
  it('holds about ten festival days a year', () => {
    let total = 0;
    for (const uid of UIDS) total += listFestivalDays(uid, YEARS).length;
    const mean = total / (UIDS.length * YEARS);
    expect(STAND_IN_FESTIVAL_DAYS).toBe(10);
    expect(mean).toBeGreaterThanOrEqual(8);
    expect(mean).toBeLessThanOrEqual(12);
    expect(listFestivalDays(1, YEARS)).toEqual(listFestivalDays(1, YEARS));
    expect(listFestivalDays(2, YEARS)).not.toEqual(listFestivalDays(1, YEARS));
  });

  it("matches rng.py's draw for uid 1's first year", () => {
    // [d for d in range(112) if draw(42, 0x105, 1, d) % 112 < 10], from tools/worldgen/rng.py
    expect(listFestivalDays(1, 1)).toEqual([0, 7, 16, 20, 27, 58, 63, 64, 71, 75, 84, 97, 100]);
  });
});
