import { describe, expect, it } from 'vitest';
import { findMser5Cut } from '../src/economy/mser5.ts';
import { draw2 } from '../src/random/draw.ts';

const LENGTH = 2_000;
const RAMP_DAYS = 500;
const TWO_POW_32 = 4_294_967_296;

// Uniform noise of +-5 around 100, keyed by day.
function drawNoise(day: number): number {
  return 10 * (draw2(5, 0x50, day, 0) / TWO_POW_32 - 0.5);
}

// Climbs from 0 to 100 over the first 500 days, then holds at 100.
function buildRampThenNoise(length: number): Float64Array {
  const series = new Float64Array(length);
  for (let day = 0; day < length; day++) {
    series[day] = (day < RAMP_DAYS ? (100 * day) / RAMP_DAYS : 100) + drawNoise(day);
  }
  return series;
}

describe('findMser5Cut', () => {
  it('truncates a ramp within 10% of where it ends', () => {
    const truncation = findMser5Cut(buildRampThenNoise(LENGTH), LENGTH);
    expect(truncation % 5).toBe(0);
    expect(truncation).toBeGreaterThanOrEqual(450);
    expect(truncation).toBeLessThanOrEqual(550);
  });

  it('truncates a flat series at 0', () => {
    expect(findMser5Cut(new Float64Array(LENGTH), LENGTH)).toBe(0);
    expect(findMser5Cut(new Float64Array(LENGTH).fill(2_500.3), LENGTH)).toBe(0);
  });

  it('returns -1 for a series still trending, or too short for one batch', () => {
    const trending = new Float64Array(1_000);
    for (let day = 0; day < trending.length; day++) trending[day] = day;
    expect(findMser5Cut(trending, trending.length)).toBe(-1);
    expect(findMser5Cut(new Float64Array(4), 4)).toBe(-1);
  });

  it('reads only the whole batches inside length', () => {
    const padded = new Float64Array(5_000).fill(1e9);
    padded.set(buildRampThenNoise(LENGTH));
    const clean = findMser5Cut(buildRampThenNoise(LENGTH), LENGTH);
    expect(findMser5Cut(padded, LENGTH)).toBe(clean);
    expect(findMser5Cut(padded, LENGTH + 3)).toBe(clean);
  });
});
