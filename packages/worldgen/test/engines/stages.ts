// Free of Node imports, so the same file runs in Node and, bundled, in the browser. goldens.py's stages, line
// for line: each block runs a stage the way goldens.py opens world.generate up, and folds what it made. Each port task
// appends its block before the return.
import { WORLD_SIZES, type WorldSize } from '@nomos/sim-protocol/world-map';
import { foldParts, flattenPaths, flattenRows, type Part } from './fold.ts';
import { buildFalloff, drawLandPermille, drawTemplate } from '../../src/terrain/templates.ts';
import { raiseMountainChains } from '../../src/terrain/chains.ts';
import { markLand, findCutLevel, buildRawHeights, buildRelief, buildRise, shapeLand } from '../../src/terrain/shape.ts';
import { simulateRain } from '../../src/climate/rain.ts';
import { EROSION_PASSES, accumulate, erode, fillBasins } from '../../src/drainage/flood.ts';
import { formLakes } from '../../src/drainage/lakes.ts';
import { drain } from '../../src/drainage/drain.ts';
import { sum, uniteFlags } from '../../src/grid/grid.ts';
import { classifyCoasts, computeMoisture, measureSlopes, computeTemperature } from '../../src/climate/climate.ts';
import { assignBiomes } from '../../src/climate/biomes.ts';
import { scoreHabitability } from '../../src/settle/habitability.ts';
import { settle } from '../../src/settle/settle.ts';
import { foundCountries } from '../../src/countries/countries.ts';
import { divideRegions } from '../../src/regions/regions.ts';
import { plantFarmland } from '../../src/settle/farm.ts';
import { labelLandmasses, buildRouteGraph } from '../../src/routes/graph.ts';
import { buildRoads } from '../../src/routes/roads.ts';
import { classifyRoads } from '../../src/routes/classes.ts';
import { sailSeaLanes } from '../../src/routes/lanes.ts';
import { surveyLand } from '../../src/features/survey.ts';
import { placeWonders } from '../../src/features/wonders.ts';
import { placeWorldLandmarks } from '../../src/features/landmarks.ts';
import { generateWorld, computeWorldFingerprint } from '../../src/index.ts';
import { pickPlaceWordIndexes } from '../../src/names/place-names.ts';
import type { FeatureWorld } from '../../src/world/draft.ts';

export function printStages(seed: number, size: WorldSize): Map<string, number> {
  const [width, height] = WORLD_SIZES[size];
  const prints = new Map<string, number>();

  const template = drawTemplate(seed);
  const landPermille = drawLandPermille(seed, template);
  const falloff = buildFalloff(seed, width, height, template, landPermille);
  prints.set('falloff', foldParts(template, landPermille, falloff));

  const relief = buildRelief(seed, width, height);
  prints.set('relief', foldParts(relief));
  const { coastCut, rise } = buildRise(falloff, relief, landPermille);
  const ridges = raiseMountainChains(seed, width, height, rise);
  prints.set('chains', foldParts(coastCut, ridges));

  const raw = buildRawHeights(seed, rise, relief, ridges);
  const sea = findCutLevel(raw, landPermille);
  prints.set('raw', foldParts(sea, raw));
  prints.set('land', foldParts(markLand(raw, sea, width, height)));
  const shaped = shapeLand(seed, width, height);
  prints.set('shape', foldParts(shaped.template, shaped.elevation, shaped.ocean));

  const rained = simulateRain(seed, width, height, shaped.elevation, shaped.ocean);
  prints.set('rain', foldParts(rained.wind, rained.rain));

  let eroded = shaped.elevation;
  const passes: Part[] = [];
  for (let pass = 0; pass < EROSION_PASSES; pass++) {
    const flooded = fillBasins(seed, width, height, eroded, shaped.ocean);
    const flow = accumulate(flooded.order, flooded.receiver, rained.rain, shaped.ocean);
    eroded = erode(eroded, flooded.filled, flooded.receiver, flow, shaped.ocean);
    passes.push(flooded.filled, flooded.receiver, flooded.order, flow, eroded);
  }
  prints.set('erode', foldParts(...passes));

  const settled = fillBasins(seed, width, height, eroded, shaped.ocean);
  const pools = formLakes(width, height, eroded, settled.filled, shaped.ocean);
  prints.set('lakes', foldParts(settled.filled, settled.receiver, settled.order, pools.lake, pools.terminal, pools.level));
  const drained = drain(seed, width, height, shaped.elevation, shaped.ocean, rained.rain);
  prints.set('drain', foldParts(drained.elevation, drained.lake, drained.receiver, drained.flow, drained.river));

  const water = uniteFlags(shaped.ocean, drained.lake);
  const warmth = computeTemperature(seed, width, height, drained.elevation);
  const wetness = computeMoisture(seed, width, height, rained.rain, water, drained.river);
  const coast = classifyCoasts(width, height, drained.elevation, shaped.ocean);
  prints.set('climate', foldParts(warmth.cold, warmth.temperature, wetness, coast));

  const biome = assignBiomes(
    seed,
    width,
    height,
    drained.elevation,
    warmth.temperature,
    wetness,
    shaped.ocean,
    drained.lake,
    drained.river,
    coast,
  );
  prints.set('biomes', foldParts(biome));
  const slope = measureSlopes(width, height, drained.elevation, water);
  const score = scoreHabitability(
    width,
    height,
    biome,
    drained.elevation,
    drained.river,
    coast,
    warmth.temperature,
    wetness,
    slope,
  );
  prints.set('habitability', foldParts(slope, score));

  const landCells = water.length - sum(water);
  const settlements = settle(seed, width, height, score, landCells);
  prints.set('settle', foldParts(flattenRows(settlements.map((s) => [s.id, s.x, s.y, s.tier, s.population, s.uid]))));

  const founded = foundCountries(seed, width, height, biome, drained.river, drained.receiver, settlements, landCells);
  const nations = flattenRows(founded.countries.map((c) => [c.id, c.capital, c.colour]));
  prints.set('countries', foldParts(founded.country, nations, settlements.map((s) => s.tier)));

  // Python has no regions, so frozen-v1.json holds their prints.
  const zoned = divideRegions(width, height, biome, drained.river, drained.receiver, founded.country, settlements);
  prints.set('regions', foldParts(zoned.region, zoned.market, zoned.seat, zoned.country));

  const farmed = plantFarmland(seed, width, biome, settlements);
  prints.set('farm', foldParts(farmed));
  const mass = labelLandmasses(width, height, farmed);
  prints.set('routes', foldParts(flattenRows(buildRouteGraph(settlements, settlements.map((s) => mass[s.uid])))));
  const built = buildRoads(width, height, farmed, drained.elevation, drained.river, drained.receiver, settlements);
  prints.set('roads', foldParts(flattenPaths(built.roads), built.bridges));
  prints.set('classes', foldParts(classifyRoads(width, height, farmed, settlements, built.roads)));
  const sailed = sailSeaLanes(width, height, farmed, settlements);
  prints.set('lanes', foldParts(flattenPaths(sailed)));

  const world: FeatureWorld = {
    seed,
    width,
    height,
    elevation: drained.elevation,
    biome: farmed,
    temperature: warmth.temperature,
    moisture: wetness,
    river: drained.river,
    receiver: drained.receiver,
    coast,
    settlements,
    roads: built.roads,
    bridges: built.bridges,
  };
  const land = surveyLand(world);
  prints.set('survey', foldParts(land.slope, land.forestDepth, land.town, land.big, land.wet, land.hotspot, land.hotReach));
  const spots = placeWonders(world, land);
  prints.set('wonders', foldParts(flattenRows(spots.map((p) => [p.kind, p.x, p.y]))));
  const own = placeWorldLandmarks(world, land, spots);
  prints.set('landmarks', foldParts(flattenRows(own.map((p) => [p.kind, p.x, p.y])), flattenPaths(settlements.map((s) => s.landmarks))));

  const map = generateWorld(seed, size);
  prints.set('world', computeWorldFingerprint(map));
  // Python has no names, so frozen-v1.json holds this print: the fold of each name's index into PLACE_WORDS.
  prints.set('names', foldParts(pickPlaceWordIndexes(map)));

  return prints;
}
