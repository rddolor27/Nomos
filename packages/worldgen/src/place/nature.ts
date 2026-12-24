import { floorDiv } from '@nomos/sim-core/kernels';
import { PLACE_TILE_PX as TILE } from '@nomos/sim-protocol/place';
import { isBare } from './decor.ts';
import { AVENUE, SCATTER, TREE } from './keys.ts';
import { DIRS, OPEN, findThreshold, type Cell, type Site } from './site.ts';

interface Weighted {
  category: string;
  name: string;
  weight: number;
}

const DENSITY: Readonly<Record<string, number>> = {
  'forest-deciduous': 650,
  'forest-conifer': 650,
  peak: 260,
  mountain: 220,
  hills: 170,
  marsh: 110,
  farmland: 90,
};
const SCATTER_RATE: Readonly<Record<string, number>> = { peak: 260, mountain: 200, hills: 150 };
const ROCKY = ['hills', 'mountain', 'peak'];
const LILY_PADS = ['prop_lily-pads_0', 'prop_lily-pads_1'];

function makeWeighted(category: string, name: string, weight: number): Weighted {
  return { category, name, weight };
}

// Conifers when cold or high, palms when hot or coastal.
export function pickTreeMix(site: Site): Weighted[] {
  const { temperature: t, biome } = site.ctx;
  if (biome === 'peak' || biome === 'mountain' || t < 70) return [makeWeighted('nature', 'tree_conifer', 10)];
  if (site.isDesert() || t > 200) return [makeWeighted('scenery', 'tree_palm', 10)];
  return [
    ...pickCoolTrees(biome, t),
    makeWeighted('nature', 'tree_deciduous_mature', 8),
    makeWeighted('nature', 'tree_deciduous_young', 3),
    ...warmTrees(site),
  ];
}

function pickCoolTrees(biome: string, t: number): Weighted[] {
  const mix: Weighted[] = [];
  if (biome === 'forest-conifer' || t < 110) {
    mix.push(makeWeighted('nature', 'tree_conifer', biome === 'forest-conifer' ? 8 : 4));
  }
  if (t < 130) mix.push(makeWeighted('scenery', 'tree_autumn', 3));
  return mix;
}

function warmTrees(site: Site): Weighted[] {
  const { temperature: t, moisture: m } = site.ctx;
  const mix: Weighted[] = [];
  if (m >= 150 && 90 <= t && t <= 190) mix.push(makeWeighted('scenery', 'tree_blossom', 3));
  if (site.ctx.sea && t > 150) mix.push(makeWeighted('scenery', 'tree_palm', 2));
  return mix;
}

export function choose(site: Site, mix: readonly Weighted[], sub: number, ...key: number[]): Weighted {
  let r = site.drawBelow(
    mix.reduce((total, item) => total + item.weight, 0),
    sub,
    ...key,
  );
  for (const item of mix) {
    if (r < item.weight) return item;
    r -= item.weight;
  }
  return mix[mix.length - 1];
}

// 2 tiles off each side of the road's middle, every fourth cell from the seventh.
export function plantAvenues(site: Site, mains: readonly (readonly Cell[])[]): void {
  const mix = pickTreeMix(site);
  for (const cells of mains) {
    const northSouth = cells.length > 0 && cells[0][0] === cells[cells.length - 1][0];
    const dx = northSouth ? 2 : 0;
    const dy = northSouth ? 0 : 2;
    for (let k = 6; k < cells.length; k += 4) {
      const [x, y] = cells[k];
      plantAvenueTree(site, mix, x - dx, y - dy);
      plantAvenueTree(site, mix, x + dx, y + dy);
    }
  }
}

function plantAvenueTree(site: Site, mix: readonly Weighted[], x: number, y: number): void {
  if (!isBare(site, x, y)) return;
  const tree = choose(site, mix, AVENUE, x, y);
  site.plantTree(tree.category, tree.name, x, y);
}

// Only garden trees grow there.
export function flagNearBuilt(site: Site, reach: number): Uint8Array {
  const near = new Uint8Array(site.w * site.h);
  for (let y = 0; y < site.h; y++) {
    for (let x = 0; x < site.w; x++) {
      const c = site.toCell(x, y);
      if (!((site.road[c] && !site.isWater(x, y)) || site.big[c])) continue;
      for (let cy = Math.max(0, y - reach); cy < Math.min(site.h, y + reach + 1); cy++) {
        for (let cx = Math.max(0, x - reach); cx < Math.min(site.w, x + reach + 1); cx++) near[site.toCell(cx, cy)] = 1;
      }
    }
  }
  return near;
}

interface Planting {
  density: number;
  mix: Weighted[];
  beach: Weighted[];
  noise: Int32Array;
  mid: number;
  built: Uint8Array;
  farms: Cell[];
}

export function plant(site: Site): void {
  const ctx = site.ctx;
  let density = DENSITY[ctx.biome] ?? 130;
  if (!ctx.biome.startsWith('forest')) density = floorDiv(density * (ctx.moisture + 100), 250);
  if (site.isDesert()) density = 70;
  const noise = site.sampleNoiseGrid(TREE, 80);
  const planting: Planting = {
    density,
    mix: pickTreeMix(site),
    beach: ctx.sea && ctx.temperature > 120 ? [makeWeighted('scenery', 'tree_palm', 1)] : [],
    noise,
    mid: findThreshold(noise, 500),
    built: flagNearBuilt(site, 2),
    farms: listFarms(site),
  };
  for (let by = 0; by < site.h; by += 2) {
    for (let bx = 0; bx < site.w; bx += 2) plantAt(site, bx, by, planting);
  }
  scatterPlants(site);
}

// Fruit trees grow at these.
function listFarms(site: Site): Cell[] {
  const farms: Cell[] = site.fields.map(([fx, fy, fw, fh]) => [fx + floorDiv(fw, 2), fy + floorDiv(fh, 2)]);
  for (const door of site.doors) {
    if (door.name.includes('farmhouse') || door.name === 'work_farm') farms.push([door.x, door.y]);
  }
  return farms;
}

// bare() holds only inside the place, so a tile it accepts is a tile of the grid.
function plantAt(site: Site, bx: number, by: number, planting: Planting): void {
  const x = bx + site.drawBelow(2, TREE, bx, by, 0);
  const y = by + site.drawBelow(2, TREE, bx, by, 1);
  if (!isBare(site, x, y) || isNearBig(site, x, y)) return;
  const sand = site.kind[site.toCell(x, y)] === 'sand' && !site.isDesert();
  if (sand && planting.beach.length === 0) return;
  if (!site.drawChance(computeTreeOdds(site, x, y, sand, planting), TREE, bx, by, 2)) return;
  const nearFarm = planting.farms.some(([fx, fy]) => Math.abs(x - fx) + Math.abs(y - fy) < 6);
  if (nearFarm && site.drawChance(500, TREE, x, y, 3)) {
    site.plantTree('nature', 'tree_fruit', x, y);
    return;
  }
  const tree = choose(site, sand ? planting.beach : planting.mix, TREE, x, y, 4);
  site.plantTree(tree.category, tree.name, x, y);
}

// Per mille: denser where the noise clumps, thinner near roads and buildings, and thick on the outer two rings.
function computeTreeOdds(site: Site, x: number, y: number, sand: boolean, planting: Planting): number {
  let p = floorDiv(planting.density * (planting.noise[site.toCell(x, y)] >= planting.mid ? 3 : 1), 2);
  if (planting.built[site.toCell(x, y)]) p = floorDiv(p, 3);
  if (Math.min(x, y, site.w - 1 - x, site.h - 1 - y) <= 1 && !sand && !site.isDesert()) p = Math.max(p, 650);
  return p;
}

// Or on a tile next to it.
function isNearBig(site: Site, x: number, y: number): boolean {
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (site.isInside(x + dx, y + dy) && site.big[site.toCell(x + dx, y + dy)]) return true;
    }
  }
  return false;
}

function pickScatterItems(site: Site, rocky: boolean): Weighted[] {
  const ctx = site.ctx;
  const items = site.isDesert()
    ? [
        makeWeighted('scenery', 'prop_reeds', 4),
        makeWeighted('scenery', 'prop_beach-rocks', 2),
        makeWeighted('nature', 'rock_boulder', 1),
        makeWeighted('nature', 'rock_outcrop', 1),
      ]
    : [
        makeWeighted('nature', 'prop_bush', 3),
        makeWeighted('nature', 'prop_flower-patch', 2 + floorDiv(ctx.moisture, 80)),
        makeWeighted('nature', 'rock_boulder', rocky ? 8 : 1),
      ];
  if (rocky) items.push(makeWeighted('nature', 'rock_outcrop', ctx.biome === 'peak' ? 6 : 3));
  return items;
}

export function scatterPlants(site: Site): void {
  const items = pickScatterItems(site, ROCKY.includes(site.ctx.biome));
  const rate = site.isDesert() ? 140 : (SCATTER_RATE[site.ctx.biome] ?? 80);
  for (let by = 0; by < site.h; by += 3) {
    for (let bx = 0; bx < site.w; bx += 3) scatterAt(site, bx, by, items, rate);
  }
  for (let y = 0; y < site.h; y++) {
    for (let x = 0; x < site.w; x++) {
      if (site.isWater(x, y)) placeLilyPads(site, x, y);
      if (isReedy(site, x, y) && site.drawChance(250, SCATTER, x, y, 8)) site.placeProp('scenery', 'prop_reeds', x, y);
    }
  }
}

function scatterAt(site: Site, bx: number, by: number, items: readonly Weighted[], rate: number): void {
  const x = bx + site.drawBelow(3, SCATTER, bx, by, 0);
  const y = by + site.drawBelow(3, SCATTER, bx, by, 1);
  if (!site.isInside(x, y) || !isBare(site, x, y) || !site.drawChance(rate, SCATTER, bx, by, 2)) return;
  if (DIRS.some(([dx, dy]) => site.isInside(x + dx, y + dy) && site.solid[site.toCell(x + dx, y + dy)] !== null)) return;
  if (site.plaza && Math.abs(x - site.cx) + Math.abs(y - site.cy) < 6) return;
  const item = choose(site, items, SCATTER, x, y);
  if (item.name !== 'rock_outcrop') site.placeProp(item.category, item.name, x, y);
  else if (isBare(site, x + 1, y)) site.placeProp(item.category, item.name, x, y, true);
}

function placeLilyPads(site: Site, x: number, y: number): void {
  const c = site.toCell(x, y);
  if (site.sea[c] || !site.hasWaterBeside(x, y) || !site.drawChance(70, SCATTER, x, y, 5)) return;
  const land = DIRS.some(([dx, dy]) => site.isInside(x + dx, y + dy) && !site.isWater(x + dx, y + dy));
  if (site.ctx.biome !== 'marsh' && !site.drawChance(400, SCATTER, x, y, 6)) return;
  if (land || site.road[c] || site.solid[c] !== null) return;
  const name = site.pick(LILY_PADS, SCATTER, x, y, 7);
  site.put('scenery', name, x * TILE + floorDiv(TILE, 2), y * TILE + 11, true);
}

function isReedy(site: Site, x: number, y: number): boolean {
  const c = site.toCell(x, y);
  if (site.ctx.biome !== 'marsh' || !OPEN.includes(site.kind[c]) || !site.hasWaterBeside(x, y)) return false;
  return !site.road[c] && site.solid[c] === null && !site.keep[c];
}
