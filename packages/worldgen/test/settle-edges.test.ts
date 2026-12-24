import { TIER_NAMES } from '@nomos/sim-protocol/world-map';
import { describe, expect, it } from 'vitest';
import { pickSites, pickTier } from '../src/settle/settle.ts';

// Cases the golden worlds barely see. Expected values are tools/worldgen/settle.py's _sites and _tier.
const WIDTH = 40;
const HEIGHT = 24;
// Seed 4 draws 54 cells of land per place.
const SEED = 4;

type Cell = readonly [x: number, y: number, score: number];

// Scored above every other cell whatever the jitter, so the sixth site is the first to feel the spacing.
const LEADERS: readonly Cell[] = [
  [2, 4, 180],
  [18, 4, 180],
  [34, 4, 180],
  [10, 18, 180],
  [26, 18, 180],
];

function findSites(cells: readonly Cell[], landCells: number): [number, number][] {
  const score = new Int32Array(WIDTH * HEIGHT);
  for (const [x, y, value] of cells) score[y * WIDTH + x] = value;
  return pickSites(SEED, WIDTH, HEIGHT, score, landCells);
}

describe('the settlement choices the goldens barely see', () => {
  it('runs its last pass at a spacing of 3, so a cell 2 from a taken one joins and a diagonal neighbour does not', () => {
    // The spacing shrinks 35, 26, 19, 14, 10, 7, 5, 3 and gives up there: (2, 12) only joins at 3, and (34, 14) would only
    // at 2.
    expect(findSites([...LEADERS, [2, 12, 60], [4, 12, 60], [34, 14, 60], [35, 15, 60]], 500)).toEqual([
      [18, 4], [26, 18], [2, 4], [10, 18], [34, 4], [4, 12], [35, 15], [2, 12],
    ]);
  });

  it('shrinks the spacing to three quarters of itself, rounded down', () => {
    // Rounded down, the second spacing is 25, and (5, 8), exactly 25 from a leader, takes the sixth place. Rounded any
    // other way it is 26, and (6, 6) takes it later.
    expect(findSites([...LEADERS, [5, 8, 50], [6, 6, 100]], 324)).toEqual([
      [18, 4], [26, 18], [2, 4], [10, 18], [34, 4], [5, 8],
    ]);
  });

  it('plans at least four places, however little land there is', () => {
    // 100 cells of land call for a single place. All five leaders would fit, so the minimum alone drops the last, (34, 4).
    expect(findSites(LEADERS, 100)).toEqual([[18, 4], [26, 18], [2, 4], [10, 18]]);
  });

  it('counts a cell scoring exactly 30 and leaves out one scoring 29', () => {
    const cells: Cell[] = [[2, 4, 30], [18, 4, 30], [34, 4, 30], [10, 18, 29], [26, 18, 29]];
    expect(findSites(cells, 100)).toEqual([[18, 4], [2, 4], [34, 4]]);
  });

  it('moves a place up a tier at exactly 500, 5,000 and 50,000 people, and keeps id 0 the capital at any size', () => {
    const createTierPicker = (id: number) => (population: number) => TIER_NAMES[pickTier(id, population)];
    expect([499, 500, 4999, 5000, 49_999, 50_000].map(createTierPicker(1))).toEqual([
      'hamlet', 'village', 'village', 'town', 'town', 'city',
    ]);
    expect([1, 1_000_000].map(createTierPicker(0))).toEqual(['capital', 'capital']);
  });
});
