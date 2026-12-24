import { LANDMARK_SLOTS, NO_LANDMARK, type WorldMap } from '@nomos/sim-protocol/world-map';
import { describe, expect, it } from 'vitest';
import { INLAND } from '../src/climate/biomes.ts';
import { placeWorldLandmarks } from '../src/features/landmarks.ts';
import { surveyLand } from '../src/features/survey.ts';
import { getX, getY } from '../src/grid/grid.ts';
import { generateWorld } from '../src/index.ts';
import type { FeatureWorld, Spot } from '../src/world/draft.ts';
import { buildFeatureWorld } from './feature-world.ts';

const SEED = 0x5eed0001;

function readWonderSpots(map: WorldMap): Spot[] {
  const { kind, cell } = map.wonders;
  return Array.from(cell, (c, w) => ({ kind: kind[w], x: getX(c, map.width), y: getY(c, map.width) }));
}

function readRecordedLandmarks(map: WorldMap, id: number): number[] {
  const slots = map.settlements.landmarks.subarray(id * LANDMARK_SLOTS, (id + 1) * LANDMARK_SLOTS);
  return Array.from(slots).filter((kind) => kind !== NO_LANDMARK);
}

// Runs survey and landmarks on the world, which fills in each settlement's landmarks, and returns them by cell.
function mapLandmarksByCell(map: WorldMap, world: FeatureWorld): Map<number, number[]> {
  placeWorldLandmarks(world, surveyLand(world), readWonderSpots(map));
  return new Map(world.settlements.map((s) => [s.uid, s.landmarks]));
}

describe('landmarks follow a settlement by its cell, not its id', { timeout: 60_000 }, () => {
  it("rebuilds the generator's own landmarks from the map's columns", () => {
    const map = generateWorld(SEED, 'standard');
    const world = buildFeatureWorld(map);
    const spots = placeWorldLandmarks(world, surveyLand(world), readWonderSpots(map));
    expect(spots.map((p) => p.kind)).toEqual(Array.from(map.landmarks.kind));
    expect(spots.map((p) => p.y * map.width + p.x)).toEqual(Array.from(map.landmarks.cell));
    const recorded = world.settlements.map((s) => readRecordedLandmarks(map, s.id));
    expect(world.settlements.map((s) => s.landmarks)).toEqual(recorded);
  });

  // Coastal settlements are left out: two of them may share a lighthouse cell, and the one that comes first takes it.
  it('gives every inland settlement the same landmarks when the ids run the other way', () => {
    const map = generateWorld(SEED, 'standard');
    const forward = buildFeatureWorld(map);
    const was = mapLandmarksByCell(map, forward);

    const backward = buildFeatureWorld(map);
    backward.settlements = backward.settlements.reverse().map((s, id) => ({ ...s, id }));
    const now = mapLandmarksByCell(map, backward);

    const inland = forward.settlements.filter((s) => map.coast[s.uid] === INLAND);
    expect(inland.some((s) => s.landmarks.length > 0), 'inland settlements with landmarks').toBe(true);
    for (const s of inland) {
      expect(now.get(s.uid), `the settlement at cell ${s.uid}`).toEqual(was.get(s.uid));
    }
  });
});
