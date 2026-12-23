import { draw2 } from '@nomos/sim-core/kernels';
import {
  LANDMARK_SLOTS,
  NO_LANDMARK,
  WORLDGEN_VERSION,
  WORLD_SIZES,
  type PathTable,
  type WorldMap,
  type WorldSize,
} from '@nomos/sim-protocol/world-map';
import { assignBiomes } from '../climate/biomes.ts';
import { classifyCoasts, computeMoisture, measureSlopes, computeTemperature } from '../climate/climate.ts';
import { simulateRain } from '../climate/rain.ts';
import { foundCountries } from '../countries/countries.ts';
import { drain } from '../drainage/drain.ts';
import { placeWorldLandmarks } from '../features/landmarks.ts';
import { surveyLand } from '../features/survey.ts';
import { placeWonders } from '../features/wonders.ts';
import { sum, uniteFlags } from '../grid/grid.ts';
import { SHAPE } from '../random/streams.ts';
import { divideRegions } from '../regions/regions.ts';
import { classifyRoads } from '../routes/classes.ts';
import { sailSeaLanes } from '../routes/lanes.ts';
import { buildRoads } from '../routes/roads.ts';
import { plantFarmland } from '../settle/farm.ts';
import { scoreHabitability } from '../settle/habitability.ts';
import { settle } from '../settle/settle.ts';
import { shapeLand } from '../terrain/shape.ts';
import type { Draft, Spot } from './draft.ts';

export interface StageTimer {
  recordLap(stage: string): void;
}

// mapdraw.py's keyed tile variant, a sub-purpose of the SHAPE stream.
const VARIANT = 0x200;
const NO_TIMER: StageTimer = { recordLap() {} };

// world.generate, stage by stage, packed as interfaces.md's WorldMap.
export function generateWorld(seed: number, size: WorldSize, timer: StageTimer = NO_TIMER): WorldMap {
  const uint = seed >>> 0;
  const [width, height] = WORLD_SIZES[size];
  const shaped = shapeLand(uint, width, height);
  timer.recordLap('shape');
  const rained = simulateRain(uint, width, height, shaped.elevation, shaped.ocean);
  timer.recordLap('rain');
  const drained = drain(uint, width, height, shaped.elevation, shaped.ocean, rained.rain);
  timer.recordLap('drain');
  const water = uniteFlags(shaped.ocean, drained.lake);
  const warmth = computeTemperature(uint, width, height, drained.elevation);
  const wetness = computeMoisture(uint, width, height, rained.rain, water, drained.river);
  const coast = classifyCoasts(width, height, drained.elevation, shaped.ocean);
  timer.recordLap('climate');
  const { elevation, lake, river, receiver } = drained;
  const biome = assignBiomes(uint, width, height, elevation, warmth.temperature, wetness, shaped.ocean, lake, river, coast);
  const slope = measureSlopes(width, height, elevation, water);
  const score = scoreHabitability(width, height, biome, elevation, river, coast, warmth.temperature, wetness, slope);
  timer.recordLap('biomes');
  const landCells = water.length - sum(water);
  const settlements = settle(uint, width, height, score, landCells);
  timer.recordLap('settle');
  const founded = foundCountries(uint, width, height, biome, river, receiver, settlements, landCells);
  timer.recordLap('countries');
  const zones = divideRegions(width, height, biome, river, receiver, founded.country, settlements);
  timer.recordLap('regions');
  const farmed = plantFarmland(uint, width, biome, settlements);
  timer.recordLap('farm');
  const built = buildRoads(width, height, farmed, elevation, river, receiver, settlements);
  const roadClass = classifyRoads(width, height, farmed, settlements, built.roads);
  timer.recordLap('roads');
  const sailed = sailSeaLanes(width, height, farmed, settlements);
  timer.recordLap('lanes');
  const draft: Draft = {
    seed: uint,
    width,
    height,
    template: shaped.template,
    wind: rained.wind,
    cold: warmth.cold,
    elevation,
    biome: farmed,
    temperature: warmth.temperature,
    moisture: wetness,
    river,
    receiver,
    coast,
    settlements,
    roads: built.roads,
    roadClass,
    bridges: built.bridges,
    lanes: sailed,
    wonders: [],
    landmarks: [],
    country: founded.country,
    countries: founded.countries,
    zones,
  };
  const land = surveyLand(draft);
  draft.wonders = placeWonders(draft, land);
  draft.landmarks = placeWorldLandmarks(draft, land, draft.wonders);
  timer.recordLap('features');
  return pack(draft);
}

function packPathTable(paths: readonly (readonly number[])[]): PathTable {
  const offsets = new Int32Array(paths.length + 1);
  for (let p = 0; p < paths.length; p++) offsets[p + 1] = offsets[p] + paths[p].length;
  const cells = new Int32Array(offsets[paths.length]);
  for (let p = 0; p < paths.length; p++) cells.set(paths[p], offsets[p]);
  return { offsets, cells };
}

function packSpotColumns(spots: readonly Spot[], width: number): { kind: Uint8Array; cell: Int32Array } {
  return { kind: Uint8Array.from(spots, (p) => p.kind), cell: Int32Array.from(spots, (p) => p.y * width + p.x) };
}

function packSettlementColumns(draft: Draft): WorldMap['settlements'] {
  const { settlements, country, zones } = draft;
  const landmarks = new Uint8Array(settlements.length * LANDMARK_SLOTS).fill(NO_LANDMARK);
  settlements.forEach((s, id) => landmarks.set(s.landmarks, id * LANDMARK_SLOTS));
  return {
    cell: Int32Array.from(settlements, (s) => s.uid),
    tier: Uint8Array.from(settlements, (s) => s.tier),
    population: Int32Array.from(settlements, (s) => s.population),
    country: Uint8Array.from(settlements, (s) => country[s.uid]),
    region: Uint16Array.from(settlements, (s) => zones.region[s.uid]),
    landmarks,
  };
}

function drawTileVariants(seed: number, cells: number): Uint8Array {
  const out = new Uint8Array(cells);
  for (let cell = 0; cell < cells; cell++) out[cell] = draw2(seed, SHAPE, VARIANT, cell) & 3;
  return out;
}

function pack(draft: Draft): WorldMap {
  const { seed, width, height, zones } = draft;
  return {
    version: WORLDGEN_VERSION,
    seed,
    width,
    height,
    template: draft.template,
    wind: draft.wind,
    cold: draft.cold,
    elevation: Int16Array.from(draft.elevation),
    biome: draft.biome,
    temperature: draft.temperature,
    moisture: draft.moisture,
    river: draft.river,
    receiver: draft.receiver,
    coast: draft.coast,
    variant: drawTileVariants(seed, width * height),
    country: draft.country,
    region: zones.region,
    market: zones.market,
    settlements: packSettlementColumns(draft),
    countries: {
      capital: Int32Array.from(draft.countries, (c) => c.capital),
      colour: Uint8Array.from(draft.countries, (c) => c.colour),
    },
    regions: { seat: zones.seat, country: zones.country },
    roads: packPathTable(draft.roads),
    lanes: packPathTable(draft.lanes),
    roadClass: draft.roadClass,
    bridges: Int32Array.from(draft.bridges),
    wonders: packSpotColumns(draft.wonders, width),
    landmarks: packSpotColumns(draft.landmarks, width),
  };
}
