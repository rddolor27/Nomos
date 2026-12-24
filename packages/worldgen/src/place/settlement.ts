import { floorDiv } from '@nomos/sim-core/kernels';
import { PLACE_TILE_PX as TILE } from '@nomos/sim-protocol/place';
import { layGrid } from './grid.ts';
import { LOT, MARK, WORK } from './keys.ts';
import { nameLandmarkFrame } from './landmarks.ts';
import { buildPlan, buildRing, type Plan } from './plan.ts';
import { layRings } from './rings.ts';
import { findCentreSpot, pave, listRoadSides, traceStraightRoad } from './roads.ts';
import { findDoorOffset, findFrame, OPEN, measureRise, type Cell, type CellTest, type Lot, type Site } from './site.ts';
import type { Wall } from './walls.ts';

type Pair = readonly [number, number];

export const PLAZAS: Readonly<Record<string, Pair>> = { capital: [28, 8], city: [26, 8], town: [20, 6] };
// A capital's and a city's civic set is the large one (M3.1's Part 3, Task 13, Rule 7). The first is the hall, which faces
// the plaza from the north.
const LARGE_CIVIC = [
  'civic_town-hall_large',
  'civic_courthouse_large',
  'civic_library_large',
  'civic_records-office',
  'civic_police-station',
  'civic_clinic_large',
  'civic_school_large',
  'shop_general',
  'shop_warehouse',
];
export const CIVIC: Readonly<Record<string, readonly string[]>> = {
  capital: LARGE_CIVIC,
  city: LARGE_CIVIC,
  town: ['civic_town-hall', 'civic_police-station', 'civic_clinic', 'civic_school', 'shop_general'],
};
// Tiles past the ring line that the works of a walled place aim at.
const BEYOND = 4;
const OUTSKIRTS: readonly Pair[] = [
  [-1, 0],
  [1, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

export function requirePlaza(site: Site): readonly [px: number, py: number, pw: number, ph: number] {
  if (site.plaza === null) throw new Error('a town stage ran before lay_town');
  return site.plaza;
}

// Returns each main road's cells, from the plaza out.
export function layTown(site: Site): Cell[][] {
  const tier = site.ctx.tier ?? '';
  const [pw, ph] = PLAZAS[tier];
  const [px, py] = findCentreSpot(site, pw, ph, 4, 2, 3);
  site.plaza = [px, py, pw, ph];
  site.cx = px + floorDiv(pw, 2);
  site.cy = py + floorDiv(ph, 2);
  for (let y = py; y < py + ph; y++) {
    for (let x = px; x < px + pw; x++) {
      const c = site.toCell(x, y);
      site.kind[c] = 'paving';
      site.road[c] = 1;
      site.keep[c] = 1;
    }
  }
  const plan = buildPlan(site);
  const wall = buildRing(site, plan);
  site.plan = plan;
  site.wall = wall;
  const mains = laySpokes(site, wall);
  layStreets(site, wall, plan, mains);
  wall.reserve(site);
  return mains;
}

// Each narrows to a country road, as wide as the gate, from a tile inside the ring line to 2 tiles past it.
function laySpokes(site: Site, wall: Wall): Cell[][] {
  const [px, py, pw, ph] = requirePlaza(site);
  const { cx, cy } = site;
  const ends: Readonly<Record<string, readonly [Cell, Cell]>> = {
    n: [[cx, py - 1], [cx, wall.y0 - 2]],
    e: [[px + pw, cy], [wall.x1 + 2, cy]],
    s: [[cx, py + ph], [cx, wall.y1 + 2]],
    w: [[px - 1, cy], [wall.x0 - 2, cy]],
  };
  return listRoadSides(site).map((side) => {
    const cells = traceStraightRoad(site, ...ends[side]);
    const k = cells.findIndex(([x, y]) => wall.measureInset(x, y) < 2);
    const main = k < 0 ? cells : cells.slice(0, k);
    pave(site, main, 'main');
    pave(site, cells.slice(main.length), 'country');
    return main;
  });
}

// A winding town lays the grid until its lanes come.
function layStreets(site: Site, wall: Wall, plan: Plan, mains: readonly (readonly Cell[])[]): void {
  const plaza = requirePlaza(site);
  if (plan.rings !== null) {
    layRings(site, wall, plaza, [plan.line.hx, plan.line.hy], plan.rings, listSidesWithoutMain(site, mains));
  } else if (plan.grid !== null) {
    layGrid(site, wall, plaza, plan.grid);
  }
}

// No road from the map, or one that came to nothing.
function listSidesWithoutMain(site: Site, mains: readonly (readonly Cell[])[]): string[] {
  const sides = listRoadSides(site);
  return [...'nesw'].filter((side) => !sides.some((s, i) => s === side && mains[i].length > 0));
}

export function layVillage(site: Site): void {
  const hamlet = site.ctx.tier === 'hamlet';
  const gw = hamlet ? 3 : 7;
  const gh = hamlet ? 3 : 5;
  const [gx, gy] = findCentreSpot(site, gw, gh, 3, 2, 3);
  site.cx = gx + floorDiv(gw, 2);
  site.cy = gy + floorDiv(gh, 2);
  for (let y = gy; y < gy + gh; y++) {
    for (let x = gx; x < gx + gw; x++) layGreenTile(site, x, y, gx < x && x < gx + gw - 1 && gy < y && y < gy + gh - 1);
  }
  site.keep[site.toCell(site.cx, site.cy)] = 0;
  site.placeProp('nature', 'prop_well', site.cx, site.cy);
  site.green = [];
  for (let y = gy + 1; y < gy + gh - 1; y++) {
    for (let x = gx + 1; x < gx + gw - 1; x++) site.green.push([x, y]);
  }
}

// A green's inner tiles are meadow kept clear, and a path rings them.
function layGreenTile(site: Site, x: number, y: number, inner: boolean): void {
  const c = site.toCell(x, y);
  if (inner) {
    site.kind[c] = 'meadow';
    site.keep[c] = 1;
  } else {
    site.kind[c] = 'path';
    site.road[c] = 1;
  }
}

// In building order, the hall first; no civic library where the landmarks hold one.
export function listCivicBuildings(site: Site): string[] {
  const library = site.ctx.landmarks.includes('library');
  return CIVIC[site.ctx.tier ?? ''].filter((name) => !(library && name === 'civic_library_large'));
}

// `first` is the list position of names[0]; a building's lot salt is its position.
export function placeCivic(site: Site, names: readonly string[], first = 0): void {
  const [, py, , ph] = requirePlaza(site);
  names.forEach((name, k) => {
    const f = findFrame('buildings', name);
    let target: Cell = [site.cx, site.cy];
    if (name.startsWith('civic_town-hall')) target = [site.cx, py];
    else if (name === 'shop_warehouse') {
      target = [site.cx + floorDiv(site.w, 3) * (site.drawChance(500, LOT, 90) ? 1 : -1), site.cy + ph];
    }
    const lot = site.findLot(f.footprintW, f.footprintH, measureRise(f), [findDoorOffset(f)], target, { spur: 1, salt: first + k });
    if (lot) site.settle('buildings', name, lot);
  });
}

export function isOnPlaza(site: Site, x: number, y: number): boolean {
  const [px, py, pw, ph] = requirePlaza(site);
  const c = site.toCell(x, y);
  return px <= x && x < px + pw && py < y && y < py + ph && site.solid[c] === null && !site.shade[c];
}

export function findPlazaLot(site: Site, category: string, name: string, target: Cell, salt: number): Lot | null {
  const f = findFrame(category, name);
  const isPlazaGround = (x: number, y: number): boolean => isOnPlaza(site, x, y);
  const lot = site.findLot(f.footprintW, f.footprintH, measureRise(f), [], target, { groundOk: isPlazaGround, salt });
  if (lot) site.build(category, name, lot.tx, lot.ty);
  return lot;
}

// placeTrades sets the stalls between these.
export function placePlaza(site: Site): void {
  const [px, py, pw, ph] = requirePlaza(site);
  const marks = site.ctx.landmarks;
  const left = isTowerLeft(site);
  if (marks.includes('clock-tower')) {
    findPlazaLot(site, 'landmarks', 'landmark_clock-tower', [left ? px + 1 : px + pw - 1, py + ph - 1], 1);
  }
  if (marks.includes('fountain')) findPlazaLot(site, 'landmarks', nameLandmarkFrame('fountain'), [site.cx, py + ph - 1], 2);
}

// Whether the clock tower stands at the plaza's left end, which puts the first stall at the right.
export function isTowerLeft(site: Site): boolean {
  return site.drawChance(500, MARK, 1);
}

export function placeVillageShop(site: Site): void {
  if (site.ctx.tier !== 'village') return;
  if (site.drawChance(500, LOT, 70)) {
    const f = findFrame('buildings', 'shop_general');
    const lot = site.findLot(4, 2, measureRise(f), [32], [site.cx, site.cy], { spur: 2, salt: 71 });
    if (lot) site.settle('buildings', 'shop_general', lot);
    return;
  }
  const f = findFrame('buildings', 'shop_market-stall');
  const stalls = 1 + site.drawBelow(2, LOT, 72);
  for (let i = 0; i < stalls; i++) {
    const lot = site.findLot(3, 2, measureRise(f), [24], [site.cx, site.cy], { spur: 1, salt: 73 + i });
    if (lot) site.settle('buildings', 'shop_market-stall', lot);
  }
}

// A keyed point past a walled place's ring line, where its direction points, or a third of the way to the edge of an open
// place.
export function pickOutskirtsPoint(site: Site, salt: number): Cell {
  const [dx, dy] = site.pick(OUTSKIRTS, WORK, salt);
  const { wall } = site;
  if (wall === null) return [site.cx + floorDiv(dx * site.w, 3), site.cy + floorDiv(dy * site.h, 3)];
  return [stepPastLine(dx, site.cx, wall.x0, wall.x1), stepPastLine(dy, site.cy, wall.y0, wall.y1)];
}

// BEYOND tiles past the edge of the ring line that `step` points to, or `middle` along a zero step.
function stepPastLine(step: number, middle: number, lo: number, hi: number): number {
  if (step === 0) return middle;
  return step > 0 ? hi + BEYOND : lo - BEYOND;
}

// The works of a walled place that go out to its outskirts stand past the ring line, however near the nearest lot inside
// it lies to a road. Undefined for an open place, whose works take any buildable ground.
function makePastWallTest(site: Site): CellTest | undefined {
  const { wall } = site;
  return wall === null ? undefined : (x, y) => site.isBuildable(x, y) && !wall.contains(x, y);
}

export function placeWorks(site: Site): void {
  const names = listWorks(site);
  names.forEach((name, i) => {
    const f = findFrame('buildings', name);
    const fw = f.footprintW;
    const fh = f.footprintH;
    const central = name === 'work_workshop' || name === 'work_fuel-works';
    const target = central ? ([site.cx, site.cy] as const) : pickOutskirtsPoint(site, 10 + i);
    const groundOk = central ? undefined : makePastWallTest(site);
    const lot =
      site.findLot(fw, fh, measureRise(f), [floorDiv(fw * TILE, 2)], target, { spur: 4, groundOk, salt: 20 + i }) ??
      site.findLot(fw, fh, measureRise(f), [], target, { groundOk, salt: 30 + i });
    if (lot) site.settle('buildings', name, lot);
  });
}

function listWorks(site: Site): string[] {
  const { biome, tier } = site.ctx;
  const names: string[] = [];
  if (biome === 'farmland' || biome === 'grassland') names.push(site.pick(['work_farm', 'work_pasture'], WORK, 1));
  if (biome.startsWith('forest')) names.push('work_lumber-camp');
  if (biome === 'hills' || biome === 'mountain' || biome === 'peak') {
    names.push(site.pick(['work_quarry', 'work_mine'], WORK, 2));
  }
  if (tier === 'town' || tier === 'city' || tier === 'capital') {
    names.push(site.pick(['work_workshop', 'work_fuel-works'], WORK, 3));
  }
  return names;
}

export function placeDock(site: Site): void {
  const up = measureRise(findFrame('buildings', 'work_dock'));
  let best: [cost: number, tx: number, ty: number] | null = null;
  for (let ty = 1; ty < site.h - 4; ty++) {
    for (let tx = 1; tx < site.w - 5; tx++) {
      if (!site.canFit(tx, ty, 4, 2, up, (x, y) => isDockGround(site, x, y, ty)) || !hasSeaBelow(site, tx, ty)) continue;
      const cost = Math.abs(tx + 2 - site.cx) + site.drawBelow(6, WORK, 40, tx, ty);
      if (best === null || cost < best[0]) best = [cost, tx, ty];
    }
  }
  if (best === null) return;
  site.build('buildings', 'work_dock', best[1], best[2]);
  site.doors.push({ name: 'work_dock', x: best[1] - 1, y: best[2] + 1 });
}

// Sea in both rows below the dock's footprint.
function hasSeaBelow(site: Site, tx: number, ty: number): boolean {
  for (const dy of [2, 3]) {
    for (let x = tx; x < tx + 4; x++) {
      if (!site.sea[site.toCell(x, ty + dy)]) return false;
    }
  }
  return true;
}

// The shed stands on land, its front row on the shore tiles of a south-facing coast.
export function isDockGround(site: Site, x: number, y: number, ty: number): boolean {
  const c = site.toCell(x, y);
  if (!OPEN.includes(site.kind[c]) || site.road[c] || site.solid[c] !== null || site.keep[c] || site.shade[c]) return false;
  return y === ty || site.sea[site.toCell(x, y + 1)] === 1;
}
