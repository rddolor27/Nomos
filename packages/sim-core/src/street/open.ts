import { openLife } from '../life/store.ts';
import type { Homes } from '../spawn/homes.ts';
import { getDay } from '../time/calendar.ts';
import type { Ground } from '../world/ground.ts';
import { STREETS, TICK, type World } from '../world/world.ts';
import { MAX_PREMISES, buildFields, requireFields } from './fields.ts';
import type { Shops } from './shops.ts';
import { sleepUntil } from './timetable.ts';

// Cells as y * width + x, premises then leisure sites.
export function createDoorCells(shops: Shops, width: number): Int32Array {
  const cells = new Int32Array(shops.count);
  for (let p = 0; p < shops.count; p++) cells[p] = shops.doorY[p] * width + shops.doorX[p];
  return cells;
}

// The store has keeper and stall slots for at most MAX_PREMISES premises.
function requireSites(shops: Shops): void {
  if (shops.premises > MAX_PREMISES) {
    throw new RangeError(`${shops.premises} premises are past the ${MAX_PREMISES} a layout reserves`);
  }
}

// Asked before the live town is folded. A town with no premises makes no streets and always fits.
export function canFitStreets(world: World, ground: Ground, shops: Shops): boolean {
  if (shops.premises === 0) return true;
  try {
    requireSites(shops);
    requireFields(ground, createDoorCells(shops, ground.width), world.fields.length);
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
  return true;
}

function countSellers(shops: Shops, good: number): number {
  let sellers = 0;
  for (let p = 0; p < shops.count; p++) sellers += (shops.goods[p] >> good) & 1;
  return sellers;
}

function findNthSeller(shops: Shops, good: number, n: number): number {
  let left = n;
  for (let p = 0; p < shops.count; p++) {
    if (((shops.goods[p] >> good) & 1) === 0) continue;
    if (left === 0) return p;
    left--;
  }
  return -1;
}

// A good's rows go round the shops that sell it (Ruling 1); a good no shop sells has no premises.
function assignFirmShops(world: World, shops: Shops): void {
  const { firms, goods, errands } = world;
  for (let f = 0; f < firms.count[0]; f++) {
    const good = goods.good[f];
    const sellers = countSellers(shops, good);
    errands.firmShop[f] = sellers === 0 ? 0 : findNthSeller(shops, good, (f - goods.firstRow[good]) % sellers) + 1;
  }
}

// Households are seated in the order spawnPeople used.
function fillHomes(world: World, homes: Homes): void {
  const { households, errands, life, ground } = world;
  let blob = 0;
  for (let h = 0; h < households.count[0]; h++) {
    const home = households.home[h];
    const cell = homes.doorY[home] * ground.width + homes.doorX[home];
    for (let member = 0; member < households.size[h]; member++) {
      errands.homeCell[blob] = cell;
      life.housemates[blob++] = households.size[h] - 1;
    }
  }
}

// The world must be a freshly spawned town. A ground or layout the fields don't fit throws before anything is written.
export function createStreets(world: World, shops: Shops, homes: Homes): void {
  const { ground, errands, fields, globals } = world;
  requireSites(shops);
  buildFields(ground, createDoorCells(shops, ground.width), fields);
  for (let p = 0; p < shops.count; p++) {
    errands.siteKind[p] = shops.kind[p];
    errands.siteX[p] = shops.doorX[p];
    errands.siteY[p] = shops.doorY[p];
  }
  for (let p = 0; p < shops.premises; p++) errands.shopStall[p] = shops.stall[p];
  assignFirmShops(world, shops);
  fillHomes(world, homes);
  openLife(world.life, shops, ground, world.agents.count[0], globals[TICK], world.seed);
  globals[STREETS] = 1;
  const day = getDay(globals[TICK]);
  for (let i = 0; i < world.agents.count[0]; i++) sleepUntil(world, i, day);
}

export function closeStreets(world: World): void {
  world.errands.bytes.fill(0);
  world.life.bytes.fill(0);
  world.globals[STREETS] = 0;
}
