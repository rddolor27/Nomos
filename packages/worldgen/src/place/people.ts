import { drawKeyedBelow, floorDiv } from '@nomos/sim-core/kernels';
import { PLACE_TILE_PX as TILE } from '@nomos/sim-protocol/place';
import { CROWD } from '../random/streams.ts';
import { COUNT, EMOTE, FACE, JOB, POSE, SPOT } from './keys.ts';
import { drawLook } from './looks.ts';
import { DIRS, PERSON_Y, PROP_Y, type Cell, type Person, type Site } from './site.ts';

export type Job = readonly [job: string, tiles: readonly Cell[]];
export type FacingHint = (i: number) => string;

const CROWDS: Readonly<Record<string, readonly [lo: number, hi: number]>> = {
  capital: [150, 300],
  city: [150, 300],
  town: [60, 120],
  village: [25, 50],
  hamlet: [10, 20],
};
// The populations a crowd rises across: a tier's smallest settlement to ten times that, as settle.py's tiers divide them.
const CROWD_POPULATIONS: Readonly<Record<string, readonly [smallest: number, largest: number]>> = {
  capital: [50_000, 500_000],
  city: [50_000, 500_000],
  town: [5_000, 50_000],
  village: [500, 5_000],
  hamlet: [50, 500],
};
const EXPRESSIONS = [...new Array<string>(7).fill('neutral'), 'happy', 'happy', 'blink'];
const EMOTES = ['heart', 'coin', 'food', 'question', 'sweat'];
const STAND_FACINGS = ['down', 'down', 'down', 'left', 'right', 'up'];

interface Crowd {
  site: Site;
  taken: Set<number>;
  people: Person[];
  facingHint: FacingHint | null;
  emotes: readonly string[];
}

function drawCrowdBelow(site: Site, n: number, sub: number, ...key: number[]): number {
  return drawKeyedBelow(n, site.ctx.seed, CROWD, sub, ...key);
}

// Jobs come first.
export function populate(
  site: Site,
  count: number,
  jobs: readonly Job[],
  spots: readonly Cell[],
  facingHint: FacingHint | null = null,
  emotes: readonly string[] = EMOTES,
): void {
  const crowd: Crowd = { site, taken: new Set(), people: [], facingHint, emotes };
  let i = 0;
  for (const [job, tiles] of jobs) {
    if (placeWorker(crowd, job, tiles, i)) i++;
  }
  const benches = listFreeBenches(crowd);
  const pool = spots.filter(([x, y]) => !crowd.taken.has(site.toCell(x, y)));
  for (; crowd.people.length < count && pool.length > 0; i++) placeFromPool(crowd, pool, benches, i);
  site.people = crowd.people;
}

// A keyed walk through the job's tiles. Whether one was free.
function placeWorker(crowd: Crowd, job: string, tiles: readonly Cell[], i: number): boolean {
  const site = crowd.site;
  for (let k = 0; k < tiles.length; k++) {
    const [x, y] = tiles[drawCrowdBelow(site, tiles.length, JOB, i, k)];
    if (crowd.taken.has(site.toCell(x, y))) continue;
    addPerson(crowd, x, y, job, 'stand', pickFacing(crowd, x, y, i, 'stand'), i);
    return true;
  }
  return false;
}

function listFreeBenches(crowd: Crowd): Cell[] {
  const site = crowd.site;
  const benches: Cell[] = [];
  for (let y = 0; y < site.h; y++) {
    for (let x = 0; x < site.w; x++) {
      if (site.solid[site.toCell(x, y)] === 'prop_bench' && !crowd.taken.has(site.toCell(x, y))) benches.push([x, y]);
    }
  }
  return benches;
}

// A lonely sort keeps off taken neighbours.
function placeFromPool(crowd: Crowd, pool: Cell[], benches: Cell[], i: number): void {
  const site = crowd.site;
  const [x, y] = pool.splice(drawCrowdBelow(site, pool.length, SPOT, i), 1)[0];
  const kind = site.road[site.toCell(x, y)] && drawCrowdBelow(site, 100, POSE, i) < 45 ? 'walk' : 'stand';
  const lonely = drawCrowdBelow(site, 3, SPOT, i, 1) > 0;
  if (benches.length > 0 && drawCrowdBelow(site, 100, POSE, i, 1) < 18) {
    const [bx, by] = benches.splice(drawCrowdBelow(site, benches.length, POSE, i, 5), 1)[0];
    addPerson(crowd, bx, by, null, 'sit', 'down', i);
  } else if (!(lonely && isNextToTaken(crowd, x, y))) {
    addPerson(crowd, x, y, null, kind, pickFacing(crowd, x, y, i, kind), i);
  }
}

function isNextToTaken(crowd: Crowd, x: number, y: number): boolean {
  const site = crowd.site;
  return DIRS.some(([dx, dy]) => site.isInside(x + dx, y + dy) && crowd.taken.has(site.toCell(x + dx, y + dy)));
}

function addPerson(crowd: Crowd, x: number, y: number, job: string | null, pose: string, facing: string, i: number): void {
  const site = crowd.site;
  const expression = EXPRESSIONS[drawCrowdBelow(site, 10, FACE, i)];
  const step = pose === 'walk' ? drawCrowdBelow(site, 2, POSE, i, 2) : 0;
  const emote = pickEmote(crowd, job, pose, expression, i);
  // A sitter is anchored just in front of the bench, so it draws over it, and lifted onto the seat.
  const lift = pose === 'sit' && site.solid[site.toCell(x, y)] === 'prop_bench' ? 5 : 0;
  const jitter = lift ? 0 : drawCrowdBelow(site, 5, SPOT, i, 9) - 2;
  const look = drawLook(site.ctx.seed, crowd.people.length);
  const px = x * TILE + floorDiv(TILE, 2) + jitter;
  const py = y * TILE + (lift ? PROP_Y + 1 : PERSON_Y);
  crowd.people.push({ look, pose, facing, step, expression, job, emote, x: px, y: py, lift });
  crowd.taken.add(site.toCell(x, y));
}

function pickEmote(crowd: Crowd, job: string | null, pose: string, expression: string, i: number): string | null {
  const site = crowd.site;
  if (drawCrowdBelow(site, 100, EMOTE, i) >= 14) return null;
  if (pose === 'sit' && expression === 'blink') return 'sleep';
  const emote = crowd.emotes[drawCrowdBelow(site, crowd.emotes.length, EMOTE, i, 1)];
  return job && (emote === 'heart' || emote === 'food') ? 'sweat' : emote;
}

function pickFacing(crowd: Crowd, x: number, y: number, i: number, kind: string): string {
  const site = crowd.site;
  if (crowd.facingHint) return crowd.facingHint(i);
  if (kind !== 'walk') return STAND_FACINGS[drawCrowdBelow(site, 6, POSE, i, 4)];
  const west = x > 0 && site.road[site.toCell(x - 1, y)] === 1;
  const east = x + 1 < site.w && site.road[site.toCell(x + 1, y)] === 1;
  const turn = drawCrowdBelow(site, 2, POSE, i, 3);
  return west || east ? ['left', 'right'][turn] : ['down', 'up'][turn];
}

// A crowd's size: three parts the settlement's population across its tier's band, one part a keyed wobble.
function computeCrowdSize(site: Site): number {
  const tier = site.ctx.tier ?? '';
  const [lo, hi] = CROWDS[tier];
  const [smallest, largest] = CROWD_POPULATIONS[tier];
  const grown = Math.min(Math.max(site.ctx.population, smallest), largest) - smallest;
  const share = floorDiv(grown * 1000, largest - smallest);
  return lo + floorDiv((hi - lo) * (3 * share + drawCrowdBelow(site, 1000, COUNT)), 4000);
}

export function populateSettlement(site: Site): void {
  const count = computeCrowdSize(site);
  const spots: Cell[] = [];
  for (let y = 0; y < site.h; y++) {
    for (let x = 0; x < site.w; x++) {
      if (isCrowdSpot(site, x, y)) spots.push([x, y]);
    }
  }
  populate(site, count, listJobs(site), spots);
}

// Standable tiles on a road, in a kept space or near the centre, off the fields.
function isCrowdSpot(site: Site, x: number, y: number): boolean {
  const c = site.toCell(x, y);
  if (!site.isStandable(x, y) || site.kind[c].startsWith('crop')) return false;
  return site.road[c] === 1 || site.keep[c] === 1 || Math.abs(x - site.cx) + Math.abs(y - site.cy) < 10;
}

// In place.py's order.
function listJobs(site: Site): Job[] {
  const tier = site.ctx.tier ?? '';
  const jobs: Job[] = [];
  const police = listTilesByDoors(site, 'civic_police-station', 2);
  if (police.length > 0) jobs.push(...repeatJob(['police', police], tier === 'city' || tier === 'capital' ? 2 : 1));
  const clinic = listTilesByDoors(site, 'civic_clinic', 1);
  if (clinic.length > 0) jobs.push(['clinic', clinic]);
  jobs.push(...listStallKeeperJobs(site));
  const shop = listTilesByDoors(site, 'shop_general', 1);
  if (shop.length > 0 && !site.places.has('shop_market-stall')) jobs.push(['merchant', shop]);
  const crops = listCropTiles(site);
  if (crops.length > 0) jobs.push(...repeatJob(['farmer', crops], site.fields.length > 2 ? 2 : 1));
  jobs.push(...listBuilderJobs(site));
  return jobs;
}

function repeatJob(job: Job, times: number): Job[] {
  return new Array<Job>(times).fill(job);
}

function listBuilderJobs(site: Site): Job[] {
  const works = listTilesByDoors(site, 'work_workshop', 2);
  return works.length > 0 ? [['builder', works]] : [];
}

// Standable tiles in front of each door of a building, reach either side, on the door's row and the one below. A large
// civic building's name extends its small one's, so the clinic's nurse stands at either.
function listTilesByDoors(site: Site, name: string, reach: number): Cell[] {
  const tiles: Cell[] = [];
  for (const door of site.doors) {
    if (!door.name.startsWith(name)) continue;
    for (let dx = -reach; dx <= reach; dx++) {
      for (const dy of [0, 1]) {
        const x = door.x + dx;
        const y = door.y + dy;
        if (site.isInside(x, y) && site.isStandable(x, y)) tiles.push([x, y]);
      }
    }
  }
  return tiles;
}

function listStallKeeperJobs(site: Site): Job[] {
  const jobs: Job[] = [];
  for (const [tx, ty, fw, fh] of (site.places.get('shop_market-stall') ?? []).slice(0, 3)) {
    const beside: Cell[] = [
      [tx - 1, ty + fh - 1],
      [tx + fw, ty + fh - 1],
      [tx + floorDiv(fw, 2), ty + fh],
    ];
    const free = beside.filter(([x, y]) => site.isInside(x, y) && site.isStandable(x, y));
    if (free.length > 0) jobs.push(['merchant', free]);
  }
  return jobs;
}

function listCropTiles(site: Site): Cell[] {
  const tiles: Cell[] = [];
  for (const [tx, ty, fw, fh] of site.fields) {
    for (let y = ty; y < ty + fh; y++) {
      for (let x = tx; x < tx + fw; x++) {
        if (site.solid[site.toCell(x, y)] === null) tiles.push([x, y]);
      }
    }
  }
  return tiles;
}
