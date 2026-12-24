import { BIOME_NAMES, TIER_NAMES } from '@nomos/sim-protocol/world-map';
import { describe, expect, it } from 'vitest';
import { pickCapitals, foundCountries } from '../src/countries/countries.ts';
import { WATER } from '../src/countries/grow.ts';
import type { Settlement } from '../src/settle/settle.ts';

// Cases the golden worlds barely see, expected as tools/worldgen/countries.py returns them. Seed 4 draws three countries
// on the strip, and places are listed most populous first, since the candidates keep that order.
const WIDTH = 31;
const SEED = 4;

type TierName = (typeof TIER_NAMES)[number];
type Place = readonly [x: number, tier: TierName];
type Point = readonly [x: number, y: number, tier: TierName];

function buildSettlementsAt(points: readonly Point[]): Settlement[] {
  return points.map(([x, y, tier], id) => ({
    id,
    x,
    y,
    tier: TIER_NAMES.indexOf(tier),
    population: 1_000_000 - id,
    uid: y * WIDTH + x,
    landmarks: [],
  }));
}

function buildStrip(places: readonly Place[]) {
  const settlements = buildSettlementsAt(places.map(([x, tier]) => [x, 0, tier] as const));
  const grassland = new Uint8Array(WIDTH).fill(BIOME_NAMES.indexOf('grassland'));
  const { country, countries } = foundCountries(
    SEED,
    WIDTH,
    1,
    grassland,
    new Uint8Array(WIDTH),
    new Int32Array(WIDTH).fill(-1),
    settlements,
    WIDTH,
  );
  return {
    capitals: countries.map((c) => c.capital),
    country: Array.from(country).join(''),
    tiers: settlements.map((s) => TIER_NAMES[s.tier]),
  };
}

describe('the country rules the goldens barely see', () => {
  it('passes over the last of two small countries, not the first', () => {
    // Passing over the town, the least populous, leaves two countries of three places. Passing over the city first leaves
    // only one country.
    const places: Place[] = [
      [0, 'capital'], [9, 'city'], [20, 'town'],
      [1, 'village'], [2, 'village'], [25, 'village'],
    ];
    expect(buildStrip(places)).toEqual({
      capitals: [0, 1],
      country: '1111122222222222222222222222222',
      tiers: ['capital', 'capital', 'town', 'village', 'village', 'village'],
    });
  });

  it('never passes over the first country, however few places it holds', () => {
    // The capital's country holds only the capital. Without the guard it is passed over and two countries are left.
    const places: Place[] = [
      [0, 'capital'], [15, 'city'], [30, 'town'],
      [13, 'village'], [14, 'village'], [16, 'village'], [27, 'village'], [28, 'village'], [29, 'village'],
    ];
    expect(buildStrip(places)).toEqual({
      capitals: [0, 1, 2],
      country: '1111111122222222222222233333333',
      tiers: ['capital', 'capital', 'capital', 'village', 'village', 'village', 'village', 'village', 'village'],
    });
  });

  it('leaves a country of exactly three places alone', () => {
    // All three countries hold three places. Counting three as small would pass over the town.
    const places: Place[] = [
      [0, 'capital'], [15, 'city'], [30, 'town'],
      [1, 'village'], [2, 'village'], [14, 'village'], [16, 'village'], [28, 'village'], [29, 'village'],
    ];
    expect(buildStrip(places)).toEqual({
      capitals: [0, 1, 2],
      country: '1111111122222222222222233333333',
      tiers: ['capital', 'capital', 'capital', 'village', 'village', 'village', 'village', 'village', 'village'],
    });
  });

  it('passes over a country of two places', () => {
    // Needing only two places would keep the town.
    const places: Place[] = [
      [0, 'capital'], [15, 'city'], [30, 'town'],
      [1, 'village'], [2, 'village'], [14, 'village'], [16, 'village'], [29, 'village'],
    ];
    expect(buildStrip(places)).toEqual({
      capitals: [0, 1],
      country: '1111111122222222222222222222222',
      tiers: ['capital', 'capital', 'town', 'village', 'village', 'village', 'village', 'village'],
    });
  });

  it('takes a place at exactly the spacing from a capital', () => {
    // 50 cells of land and two countries make a spacing of 5, and the town at (3, 4) is exactly 5 from the capital.
    // Rejecting an exact fit would skip it for the town at (4, 4), a little over 5 away.
    expect(pickCapitals(buildSettlementsAt([[0, 0, 'capital'], [3, 4, 'town'], [4, 4, 'town']]), 2, 50)).toEqual([0, 1]);
  });

  it('returns every town or larger, in id order, when fewer than k can be found', () => {
    // The city only fits once the spacing has run down from 7 to 1. Stopping early would leave it out, and carrying places
    // from one pass into the next would list some twice.
    const points: Point[] = [[0, 0, 'capital'], [1, 0, 'city'], [10, 0, 'town'], [20, 0, 'village'], [0, 10, 'town']];
    expect(pickCapitals(buildSettlementsAt(points), 5, 300)).toEqual([0, 1, 2, 4]);
  });

  it('charges 640 to enter a water cell', () => {
    // A water step costs 10 * WATER / 16 straight and 14 * WATER / 16 across, rounded down, which come to 400 and 560
    // for 640 and for 641 alike, so no map tells the two apart and only the constant pins it.
    expect(WATER).toBe(640);
  });
});
