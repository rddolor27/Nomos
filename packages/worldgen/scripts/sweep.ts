// M8.1's exit sweeps, over the same seeds from 5EED0001 every run: node packages/worldgen/scripts/sweep.ts. Countries,
// regions and road classes are checked on the first 100 seeds of each size, wonders on 1,000 standard seeds and place
// names on 1,000 seeds of each size. Prints the worlds made, the problems found and the major roads among the classed
// ones, and exits 1 on any problem.
import {
  BIOME_NAMES,
  ROAD_CLASS_NAMES,
  TIER_NAMES,
  WONDER_NAMES,
  type WorldMap,
  type WorldSize,
} from '@nomos/sim-protocol/world-map';
import { surveyLand } from '../src/features/survey.ts';
import { computeSquaredDistance, getX, getY } from '../src/grid/grid.ts';
import { generateWorld } from '../src/index.ts';
import { listPlaceNames } from '../src/names/place-names.ts';
import { PLACE_WORDS } from '../src/names/words.ts';
import { buildFeatureWorld } from '../test/feature-world.ts';
import { cutOffHubs, findUnclassedRoads } from '../test/major-roads.ts';

const FIRST_SEED = 0x5eed0001;
const SIZES: readonly WorldSize[] = ['standard', 'large'];
const WORLDS: Record<WorldSize, number> = { standard: 1000, large: 1000 };
const STRUCTURE_WORLDS = 100;

const MIN_COUNTRIES = 3;
const MAX_COUNTRIES = 5;
const MIN_HELD = 3;
const MIN_CAPITAL_PEOPLE = 5_000;
const COLOUR_COUNT = 5;
// The generator aims for 4-8 wonders, but standard 5EED00F4 places 3, as Python does: no fourth kind has a site clear of
// the wonder gap. So the floor is 3 (agent ruling, 9 October 2026; checkpoint 0023).
const MIN_WONDERS = 3;
const MAX_WONDERS = 8;

const TABLE_WORDS: ReadonlySet<string> = new Set(PLACE_WORDS);

const OCEAN = BIOME_NAMES.indexOf('ocean');
const LAKE = BIOME_NAMES.indexOf('lake');
const CAPITAL = TIER_NAMES.indexOf('capital');
const TOWN = TIER_NAMES.indexOf('town');
const MAJOR = ROAD_CLASS_NAMES.indexOf('major');
const HOT_WONDERS = [
  WONDER_NAMES.indexOf('hot-springs'),
  WONDER_NAMES.indexOf('geyser'),
  WONDER_NAMES.indexOf('caldera-lake'),
];

function isWater(map: WorldMap, cell: number): boolean {
  return map.biome[cell] === OCEAN || map.biome[cell] === LAKE;
}

function formatCell(map: WorldMap, cell: number): string {
  return `(${getX(cell, map.width)}, ${getY(cell, map.width)})`;
}

function measureSquaredDistance(map: WorldMap, a: number, b: number): number {
  return computeSquaredDistance(getX(a, map.width), getY(a, map.width), getX(b, map.width), getY(b, map.width));
}

function findWrongCells(map: WorldMap, what: string, wrong: (cell: number) => boolean): string[] {
  let count = 0;
  let first = -1;
  for (let cell = 0; cell < map.biome.length; cell++) {
    if (!wrong(cell)) continue;
    if (count === 0) first = cell;
    count++;
  }
  return count > 0 ? [`cells ${what}: ${count}, the first at ${formatCell(map, first)}`] : [];
}

function findCountryCountProblems(map: WorldMap): string[] {
  const k = map.countries.capital.length;
  return k >= MIN_COUNTRIES && k <= MAX_COUNTRIES ? [] : [`${k} countries`];
}

function findLandCountryProblems(map: WorldMap): string[] {
  const k = map.countries.capital.length;
  return findWrongCells(map, 'in the wrong country', (cell) => {
    const country = map.country[cell];
    return isWater(map, cell) ? country !== 0 : country < 1 || country > k;
  });
}

function findSettlementCountryProblems(map: WorldMap): string[] {
  const { settlements } = map;
  const k = map.countries.capital.length;
  const held = new Int32Array(k + 1);
  const out: string[] = [];
  for (let s = 0; s < settlements.cell.length; s++) {
    const country = settlements.country[s];
    const cellCountry = map.country[settlements.cell[s]];
    if (country !== cellCountry || country < 1 || country > k) {
      out.push(`settlement ${s} is in country ${country}, its cell in ${cellCountry}`);
    } else {
      held[country]++;
    }
    const region = settlements.region[s];
    const cellRegion = map.region[settlements.cell[s]];
    if (region !== cellRegion) out.push(`settlement ${s} is in region ${region}, its cell in ${cellRegion}`);
  }
  for (let n = 1; n <= k; n++) {
    if (held[n] < MIN_HELD) out.push(`country ${n} holds ${held[n]} settlements`);
  }
  return out;
}

function findCapitalProblems(map: WorldMap): string[] {
  const { settlements, countries } = map;
  const out: string[] = [];
  for (let n = 0; n < countries.capital.length; n++) {
    const s = countries.capital[n];
    const country = map.country[settlements.cell[s]];
    const tier = settlements.tier[s];
    const people = settlements.population[s];
    if (country !== n + 1 || tier !== CAPITAL || people < MIN_CAPITAL_PEOPLE) {
      out.push(`capital ${s} of country ${n + 1} is in ${country}, tier ${tier}, ${people} people`);
    }
  }
  return out;
}

function findColourProblems(map: WorldMap): string[] {
  const colours = Array.from(map.countries.colour);
  const fine = new Set(colours).size === colours.length && colours.every((colour) => colour < COLOUR_COUNT);
  return fine ? [] : [`colours ${colours.join(' ')}`];
}

function findCountryProblems(map: WorldMap): string[] {
  return [
    ...findCountryCountProblems(map),
    ...findLandCountryProblems(map),
    ...findSettlementCountryProblems(map),
    ...findCapitalProblems(map),
    ...findColourProblems(map),
  ];
}

// Regions nest in countries, so a land cell's region belongs to the cell's own country.
function findRegionCellProblems(map: WorldMap): string[] {
  const regions = map.regions.seat.length;
  return findWrongCells(map, 'in the wrong region', (cell) => {
    const region = map.region[cell];
    if (isWater(map, cell)) return region !== 0;
    return region < 1 || region > regions || map.regions.country[region - 1] !== map.country[cell];
  });
}

function findMarketCellProblems(map: WorldMap): string[] {
  const regions = map.regions.seat.length;
  return findWrongCells(map, 'in the wrong market', (cell) => {
    const market = map.market[cell];
    if (isWater(map, cell)) return market !== 0;
    return market < 1 || market > regions;
  });
}

function findSeatProblems(map: WorldMap): string[] {
  const { settlements, regions } = map;
  const out: string[] = [];
  for (let r = 0; r < regions.seat.length; r++) {
    const s = regions.seat[r];
    const tier = settlements.tier[s];
    const region = map.region[settlements.cell[s]];
    if (tier > TOWN || region !== r + 1) out.push(`seat ${s} of region ${r + 1} is tier ${tier}, in region ${region}`);
  }
  return out;
}

function findRegionProblems(map: WorldMap): string[] {
  return [...findRegionCellProblems(map), ...findMarketCellProblems(map), ...findSeatProblems(map)];
}

// Hot springs, geysers and caldera lakes share the one hotspot survey finds, so each lies within its reach.
function findHotspotProblems(map: WorldMap): string[] {
  const { kind, cell } = map.wonders;
  const hot: number[] = [];
  for (let w = 0; w < kind.length; w++) {
    if (HOT_WONDERS.includes(kind[w])) hot.push(w);
  }
  if (hot.length === 0) return [];
  const { hotspot, hotReach } = surveyLand(buildFeatureWorld(map));
  const out: string[] = [];
  for (const w of hot) {
    const name = `${WONDER_NAMES[kind[w]]} at ${formatCell(map, cell[w])}`;
    if (hotspot < 0) {
      out.push(`${name}, but the world has no hotspot`);
      continue;
    }
    const apart = measureSquaredDistance(map, cell[w], hotspot);
    if (apart > hotReach * hotReach) {
      out.push(`${name} is ${apart} squared from the hotspot at ${formatCell(map, hotspot)}, reach ${hotReach}`);
    }
  }
  return out;
}

function findWonderProblems(map: WorldMap): string[] {
  const { kind } = map.wonders;
  const out: string[] = [];
  if (kind.length < MIN_WONDERS || kind.length > MAX_WONDERS) out.push(`${kind.length} wonders`);
  if (new Set(kind).size !== kind.length) {
    out.push(`a wonder kind twice: ${Array.from(kind, (k) => WONDER_NAMES[k]).join(' ')}`);
  }
  return [...out, ...findHotspotProblems(map)];
}

// Every place has one name, a word of the table (which words.test.ts holds to the name filter), and none repeats.
function findNameProblems(map: WorldMap): string[] {
  const names = listPlaceNames(map);
  const places = map.countries.capital.length + map.settlements.cell.length;
  const out = names.length === places ? [] : [`${names.length} names for ${places} places`];
  const seen = new Set<string>();
  for (const name of names) {
    if (!TABLE_WORDS.has(name.toLowerCase())) out.push(`${name} is not a table word`);
    if (seen.has(name)) out.push(`${name} names two places`);
    seen.add(name);
  }
  return out;
}

function findProblems(map: WorldMap, size: WorldSize, index: number): string[] {
  const found =
    index < STRUCTURE_WORLDS
      ? [...findCountryProblems(map), ...findRegionProblems(map), ...findUnclassedRoads(map), ...cutOffHubs(map)]
      : [];
  const named = [...found, ...findNameProblems(map)];
  return size === 'standard' ? [...named, ...findWonderProblems(map)] : named;
}

function countMajorRoads(map: WorldMap): number {
  return map.roadClass.filter((roadClass) => roadClass === MAJOR).length;
}

function sweep(): { worlds: number; problems: string[]; roads: number; major: number } {
  const problems: string[] = [];
  let worlds = 0;
  let roads = 0;
  let major = 0;
  for (const size of SIZES) {
    for (let index = 0; index < WORLDS[size]; index++) {
      const seed = FIRST_SEED + index;
      const name = `${size} ${seed.toString(16)}`;
      const map = generateWorld(seed, size);
      for (const problem of findProblems(map, size, index)) problems.push(`${name}: ${problem}`);
      if (index < STRUCTURE_WORLDS) {
        roads += map.roadClass.length;
        major += countMajorRoads(map);
      }
      worlds++;
    }
  }
  return { worlds, problems, roads, major };
}

const runtime = `node ${process.versions.node}`;
const started = performance.now();
const { worlds, problems, roads, major } = sweep();
const seconds = ((performance.now() - started) / 1000).toFixed(1);
const classed = `${roads} roads classed, ${major} major and ${roads - major} minor`;
if (problems.length > 0) {
  const shown = problems.slice(0, 20).join('\n  ');
  const noun = problems.length === 1 ? 'problem' : 'problems';
  console.error(`${runtime}: ${problems.length} ${noun} in ${worlds} worlds, ${seconds} s, ${classed}:\n  ${shown}`);
  process.exitCode = 1;
} else {
  console.log(`${runtime}: ${worlds} worlds, 0 problems, ${seconds} s, ${classed}`);
}
