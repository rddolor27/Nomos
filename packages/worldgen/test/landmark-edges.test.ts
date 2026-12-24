import { LANDMARK_NAMES } from '@nomos/sim-protocol/world-map';
import { describe, expect, it } from 'vitest';
import { BEACH, GRASSLAND, INLAND, LAKE } from '../src/climate/biomes.ts';
import { CHANCES, placeWorldLandmarks } from '../src/features/landmarks.ts';
import { surveyLand } from '../src/features/survey.ts';
import { CITY, TOWN, VILLAGE } from '../src/settle/settle.ts';
import type { FeatureWorld } from '../src/world/draft.ts';

// Cases the golden worlds never see. Expected values are tools/worldgen/features.py's.

// On this seed each scene's rule decides its output; on many seeds it would not.
const SEED = 14;

// A glyph for each biome code: sea, lake, grassland, farmland, broadleaf forest, conifer forest, marsh, sand, hills,
// mountain, peak and snow. Two more mark a beach: b, grassland on one, and l, a lake on one.
const GLYPHS = '~L.fdcmshMPn';
const ON_BEACH: Record<string, number> = { b: GRASSLAND, l: LAKE };

type Xy = readonly [number, number];

interface Scene {
  rows: readonly string[];
  // Elevation by 'x,y'; every other cell stands 100 high.
  heights?: Record<string, number>;
  places?: readonly (readonly [x: number, y: number, tier: number])[];
  roads?: readonly (readonly Xy[])[];
  bridges?: readonly Xy[];
}

function drawGrass(width: number, height: number): string[] {
  return Array.from({ length: height }, () => '.'.repeat(width));
}

function replaceRow(rows: readonly string[], y: number, text: string): string[] {
  return rows.map((row, at) => (at === y ? text : row));
}

function listRowCells(x0: number, x1: number, y: number): Xy[] {
  return Array.from({ length: x1 - x0 + 1 }, (_, k): Xy => [x0 + k, y]);
}

function buildWorld(scene: Scene, seed: number): FeatureWorld {
  const width = scene.rows[0].length;
  const glyphs = scene.rows.join('');
  const elevation = new Int32Array(glyphs.length).fill(100);
  for (const [key, height] of Object.entries(scene.heights ?? {})) {
    const [x, y] = key.split(',').map(Number);
    elevation[y * width + x] = height;
  }
  const getCell = ([x, y]: Xy) => y * width + x;
  return {
    seed,
    width,
    height: scene.rows.length,
    elevation,
    biome: Uint8Array.from(glyphs, (glyph) => ON_BEACH[glyph] ?? GLYPHS.indexOf(glyph)),
    // Cold everywhere, so no glasshouse fits.
    temperature: new Uint8Array(glyphs.length),
    moisture: new Uint8Array(glyphs.length),
    river: new Uint8Array(glyphs.length),
    receiver: new Int32Array(glyphs.length).fill(-1),
    coast: Uint8Array.from(glyphs, (glyph) => (glyph in ON_BEACH ? BEACH : INLAND)),
    settlements: (scene.places ?? []).map(([x, y, tier], id) => ({
      id,
      x,
      y,
      tier,
      population: 1_000,
      uid: y * width + x,
      landmarks: [],
    })),
    roads: (scene.roads ?? []).map((path) => path.map(getCell)),
    bridges: (scene.bridges ?? []).map(getCell),
  };
}

function placeSceneLandmarks(scene: Scene, seed = SEED) {
  const world = buildWorld(scene, seed);
  const spots = placeWorldLandmarks(world, surveyLand(world), []);
  return {
    spots: spots.map((p) => [LANDMARK_NAMES[p.kind], p.x, p.y]),
    kinds: world.settlements.map((s) => s.landmarks.map((kind) => LANDMARK_NAMES[kind])),
  };
}

const SEA_11 = '~'.repeat(11);
const SEA_13 = '~'.repeat(13);

describe('the landmark choices the goldens barely see', () => {
  it("keeps features.py's odds, kind by kind, in its order", () => {
    // Nudging 20 of these 40 numbers by one, one at a time, changes no golden world.
    expect(CHANCES.map(([kind, perMille]) => [LANDMARK_NAMES[kind], ...perMille])).toEqual([
      ['clock-tower', 1000, 600, 300, 0, 0],
      ['library', 800, 500, 0, 0, 0],
      ['fountain', 500, 400, 250, 0, 0],
      ['glasshouse', 300, 300, 250, 0, 0],
      ['amphitheatre', 700, 600, 0, 0, 0],
      ['garden-terraces', 0, 0, 500, 500, 0],
      ['windmill', 0, 0, 0, 450, 400],
      ['lighthouse', 700, 700, 600, 100, 0],
    ]);
  });

  it('puts a lookout exactly 2 cells from its town', () => {
    // The only high ground is at the near edge of the lookout window, 2 cells east of the town.
    const scene: Scene = { rows: drawGrass(13, 9), heights: { '8,4': 400 }, places: [[6, 4, TOWN]] };
    expect(placeSceneLandmarks(scene).spots).toEqual([['observatory', 8, 4]]);
  });

  it('counts ground at 380 as high enough for a lookout and ground at 379 as not', () => {
    // The two are 8 apart, just room for two lookouts, and this seed wants two. A height bar one lower would place both.
    const scene: Scene = { rows: drawGrass(13, 9), heights: { '2,4': 380, '10,4': 379 }, places: [[6, 4, TOWN]] };
    expect(placeSceneLandmarks(scene).spots).toEqual([['observatory', 2, 4]]);
  });

  it('keeps a lookout out of the top row, where its icon would leave the map', () => {
    // The higher cell in row 1 has no room above it.
    const scene: Scene = { rows: drawGrass(13, 9), heights: { '4,1': 450, '4,2': 400 }, places: [[6, 3, TOWN]] };
    expect(placeSceneLandmarks(scene).spots).toEqual([['observatory', 4, 2]]);
  });

  it('keeps a lookout out of a lake, however high', () => {
    // The lake at (8, 4) is the highest cell in the window, but a lookout needs dry land.
    const scene: Scene = {
      rows: replaceRow(drawGrass(13, 9), 4, '........L....'),
      heights: { '8,4': 450, '4,4': 390 },
      places: [[6, 4, TOWN]],
    };
    expect(placeSceneLandmarks(scene).spots).toEqual([['observatory', 4, 4]]);
  });

  it("keeps a lookout off another settlement's cell", () => {
    // The village's cell ranks first on this seed but is already taken, so the lookout takes the next site.
    const scene: Scene = {
      rows: drawGrass(13, 11),
      heights: { '6,5': 420, '10,8': 400 },
      places: [
        [6, 8, TOWN],
        [6, 5, VILLAGE],
      ],
    };
    expect(placeSceneLandmarks(scene).spots).toEqual([['observatory', 10, 8]]);
  });

  it("keeps a lookout off a viaduct's cell", () => {
    // The lookout would stand on the viaduct's cell if the viaduct left it free.
    const scene: Scene = {
      rows: replaceRow(drawGrass(13, 9), 4, '..PP.PP......'),
      heights: { '2,4': 700, '3,4': 700, '4,4': 400, '5,4': 700, '6,4': 700 },
      places: [[4, 6, TOWN]],
      roads: [listRowCells(2, 6, 4)],
      bridges: [[4, 4]],
    };
    expect(placeSceneLandmarks(scene).spots).toEqual([['viaduct', 4, 4]]);
  });

  it('chooses between two bridges of equal depth by their keyed draw, then by cell', () => {
    // Two valleys of equal depth, too close for two viaducts: the draw puts (4, 4) first on seed 13 and (6, 4) first on
    // seed 14.
    const scene: Scene = {
      rows: drawGrass(13, 9),
      heights: Object.fromEntries(listRowCells(1, 9, 4).map(([x, y]) => [`${x},${y}`, x === 4 || x === 6 ? 100 : 150])),
      roads: [listRowCells(1, 9, 4)],
      bridges: [
        [4, 4],
        [6, 4],
      ],
    };
    expect(placeSceneLandmarks(scene, 13).spots).toEqual([['viaduct', 4, 4]]);
    expect(placeSceneLandmarks(scene, 14).spots).toEqual([['viaduct', 6, 4]]);
  });

  it('keeps a second lighthouse off the cell the first took', () => {
    // Both towns share the shore cell (7, 4), so the second town's lighthouse goes to (9, 4).
    const scene: Scene = {
      rows: [SEA_13, SEA_13, SEA_13, SEA_13, '.bbbbbbbbbbb.', ...drawGrass(13, 2)],
      places: [
        [6, 4, TOWN],
        [8, 4, TOWN],
      ],
    };
    expect(placeSceneLandmarks(scene)).toEqual({
      spots: [
        ['lighthouse', 7, 4],
        ['lighthouse', 9, 4],
      ],
      kinds: [['lighthouse'], ['lighthouse']],
    });
  });

  it('gives a settlement no lighthouse when the only land beside it is inland', () => {
    // The three cells below the town's spit are land but not coast.
    const scene: Scene = {
      rows: [SEA_11, SEA_11, SEA_11, SEA_11, '~~~~~b~~~~~', ...drawGrass(11, 3)],
      places: [[5, 4, TOWN]],
    };
    expect(placeSceneLandmarks(scene)).toEqual({ spots: [], kinds: [[]] });
  });

  it('gives a settlement no lighthouse when the only coast beside it is in the top row', () => {
    // Row 1 is coast, but a lighthouse there would leave the map, and the cells with room above are inland.
    const scene: Scene = {
      rows: [SEA_11, 'b'.repeat(11), '.....b.....', ...drawGrass(11, 3)],
      places: [[5, 2, TOWN]],
    };
    expect(placeSceneLandmarks(scene)).toEqual({ spots: [], kinds: [['clock-tower', 'fountain']] });
  });

  it('gives a settlement no lighthouse when its only shore cell is a lake that touches the sea', () => {
    // The lake at (6, 4) counts as coast, but a lighthouse stands only on land.
    const scene: Scene = {
      rows: [SEA_11, SEA_11, SEA_11, SEA_11, '~~~~~bl~~~~', ...drawGrass(11, 3)],
      places: [[5, 4, TOWN]],
    };
    expect(placeSceneLandmarks(scene)).toEqual({ spots: [], kinds: [[]] });
  });

  it('counts only the sea, not a lake, when choosing which shore cell takes the lighthouse', () => {
    // Sea alone puts the lighthouse east at (6, 4), 4 against 3. Counting lakes too would put it west, 6 against 5.
    const scene: Scene = {
      rows: [SEA_11, SEA_11, SEA_11, SEA_11, '....bbb~~~~', '...LLL.....', ...drawGrass(11, 2)],
      places: [[5, 4, TOWN]],
    };
    expect(placeSceneLandmarks(scene)).toEqual({ spots: [['lighthouse', 6, 4]], kinds: [['lighthouse']] });
  });

  it('fits an amphitheatre where two neighbours are hills or mountain, and a peak is no hill', () => {
    // A city's amphitheatre needs two hills beside it, or a hill and a mountain; a peak does not count.
    const makeCityScene = (ring: string): Scene => ({ rows: replaceRow(drawGrass(7, 5), 1, ring), places: [[3, 2, CITY]] });
    expect(placeSceneLandmarks(makeCityScene('..h....')).kinds).toEqual([['fountain', 'clock-tower']]);
    expect(placeSceneLandmarks(makeCityScene('..hh...')).kinds).toEqual([['amphitheatre', 'fountain']]);
    expect(placeSceneLandmarks(makeCityScene('..hM...')).kinds).toEqual([['amphitheatre', 'fountain']]);
    expect(placeSceneLandmarks(makeCityScene('..hP...')).kinds).toEqual([['fountain', 'clock-tower']]);
  });

  it('fits garden terraces to a village on hills, and not to one beside a hill and a mountain', () => {
    // Standing on hills is enough for terraces, but a mountain beside a village does not count.
    const makeVillageScene = (rows: readonly string[]): Scene => ({ rows, places: [[3, 2, VILLAGE]] });
    expect(placeSceneLandmarks(makeVillageScene(replaceRow(drawGrass(7, 5), 2, '...h...'))).kinds).toEqual([['garden-terraces']]);
    expect(placeSceneLandmarks(makeVillageScene(replaceRow(drawGrass(7, 5), 1, '..hM...'))).kinds).toEqual([['windmill']]);
  });

  it('fits a windmill to a village standing on farmland', () => {
    // Fields skip every settlement's cell, so only a hand-made map puts one on farmland.
    const scene: Scene = { rows: replaceRow(drawGrass(7, 5), 2, '...f...'), places: [[3, 2, VILLAGE]] };
    expect(placeSceneLandmarks(scene).kinds).toEqual([['windmill']]);
  });
});
