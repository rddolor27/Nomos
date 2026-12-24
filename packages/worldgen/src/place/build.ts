import { floorDiv } from '@nomos/sim-core/kernels';
import type { MapV1 } from '@nomos/sim-protocol/map';
import type { PlaceLayout } from '@nomos/sim-protocol/place';
import { placeHerds } from './animals.ts';
import { connect } from './connect.ts';
import type { PlaceContext } from './context.ts';
import { decorate, placeFields } from './decor.ts';
import { placeGreens } from './greens.ts';
import { buildGround } from './ground.ts';
import { placeHouses } from './houses.ts';
import { placeLandmarks, placeWindmill } from './landmarks.ts';
import { buildLayout } from './layout.ts';
import { plant, plantAvenues } from './nature.ts';
import { populateSettlement } from './people.ts';
import { layRoads } from './roads.ts';
import {
  listCivicBuildings,
  layTown,
  layVillage,
  placeCivic,
  placeDock,
  placePlaza,
  placeVillageShop,
  placeWorks,
  PLAZAS,
} from './settlement.ts';
import { Site } from './site.ts';
import { layGround, layRidges, layWater, pickRiverPoints } from './terrain.ts';
import { placeInnsAndStables, placeTrades } from './trades.ts';
import { buildVista, VISTA_SIZE } from './vista.ts';

const SIZES: Readonly<Record<string, readonly [number, number]>> = {
  capital: [176, 112],
  city: [176, 112],
  town: [152, 96],
  village: [80, 48],
  hamlet: [56, 32],
};
const FIELDS: Readonly<Record<string, number>> = { hamlet: 1, village: 3 };
const ROCKY = ['hills', 'mountain', 'peak'];
// Biomes whose settlements keep a pasture beside their fields.
const PASTORAL = ['farmland', 'grassland', 'hills'];

// A wonder's vista has no ground to settle, so its map is null.
export interface BuiltPlace {
  layout: PlaceLayout;
  map: MapV1 | null;
}

// place.py's build, plus the ground the port adds; the same context gives the same place.
export function buildPlace(ctx: PlaceContext): BuiltPlace {
  const site = buildSite(ctx);
  return { layout: buildLayout(site), map: ctx.wonder ? null : buildGround(site) };
}

export function buildSite(ctx: PlaceContext): Site {
  const site = createSite(ctx);
  layGround(site);
  if (ctx.wonder) buildVista(site);
  else buildSettlement(site);
  return site;
}

export function createSite(ctx: PlaceContext): Site {
  const [w, h] = ctx.wonder ? VISTA_SIZE : SIZES[ctx.tier ?? ''];
  return new Site(ctx, w, h);
}

// place.py's SETTLEMENT_STAGES, in order. The goldens fingerprint the site after each (place_goldens.py).
export const SETTLEMENT_STAGES: readonly ((site: Site) => void)[] = [
  settleWater,
  settleCentre,
  settleBuildings,
  decorate,
  settleNature,
  populateSettlement,
];

export function buildSettlement(site: Site): void {
  for (const stage of SETTLEMENT_STAGES) stage(site);
}

export function settleWater(site: Site): void {
  const ctx = site.ctx;
  const middle = [floorDiv(site.w, 4), floorDiv(site.h, 4), floorDiv(site.w * 3, 4), floorDiv(site.h * 3, 4)];
  const isSpared = (x: number, y: number): boolean => middle[0] <= x && x < middle[2] && middle[1] <= y && y < middle[3];
  const sides = [...'nesw'].filter((s) => ctx.river.includes(s));
  const depth = ctx.tier === 'city' || ctx.tier === 'capital' ? 4 : 3;
  layWater(site, ctx.sea, ctx.coast === 'cliffs', depth, sides.length > 0 ? pickRiverPoints(site, sides) : [], isSpared);
  if (ROCKY.includes(ctx.biome)) layRidges(site, ctx.biome === 'hills' ? 1 : 2, isSpared);
}

export function settleCentre(site: Site): void {
  const tier = site.ctx.tier ?? '';
  if (!(tier in PLAZAS)) {
    layVillage(site);
    layRoads(site);
    placeVillageShop(site);
    connect(site);
    return;
  }
  plantAvenues(site, layTown(site));
  layRoads(site);
  const civic = listCivicBuildings(site);
  placeCivic(site, civic.slice(0, 1));
  placePlaza(site);
  placeCivic(site, civic.slice(1), 1);
  connect(site);
}

// Premises follow the landmarks and works, whose images rise over a door's front tiles and would hide who stood there.
export function settleBuildings(site: Site): void {
  const ctx = site.ctx;
  if (ctx.sea && ctx.coast !== 'cliffs') placeDock(site);
  placeLandmarks(site);
  placeWorks(site);
  placeTrades(site);
  placeInnsAndStables(site);
  placeGreens(site);
  placeHouses(site);
  if (ctx.tier === 'village' || ctx.tier === 'hamlet' || ctx.biome === 'farmland' || ctx.farmland) settleFields(site);
  if (ctx.landmarks.includes('windmill')) placeWindmill(site);
}

export function settleNature(site: Site): void {
  plant(site);
  placeHerds(site);
}

// A hamlet's field, a village's three, or one for each side that faces farmland, and one more on farmland.
function settleFields(site: Site): void {
  const { tier, biome, farmland } = site.ctx;
  const fields = (FIELDS[tier ?? ''] ?? (farmland.length || 1)) + (biome === 'farmland' ? 1 : 0);
  placeFields(site, fields, PASTORAL.includes(biome));
}
