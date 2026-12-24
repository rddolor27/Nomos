import { BREAD, CLOTH, FISH, FUEL, MILK, TOOLS, VEGETABLES } from '@nomos/sim-core/kernels';
import { ENTITY_SHOP, ENTITY_WORKPLACE, type MapEntity, type MapV1 } from './map.ts';

// A premises is a shop or stall in a place's map, and its frame names what it sells (M2.7 Ruling 1).
const SHEET = 'buildings';
// Every stall frame starts with this.
const STALL_FRAME = `${SHEET}/shop_market-stall`;
// A stall's image is a row taller than its footprint (assets/sprites/buildings.json), so its awning hides the row north
// of it (M3.2 polish).
export const STALL_RISE_ROWS = 1;

// A front with two looks lists both frames.
export interface Trade {
  good: number;
  frames: readonly string[];
}

export const TRADES: readonly Trade[] = [
  { good: VEGETABLES, frames: ['shop_market-stall_vegetables'] },
  { good: FISH, frames: ['shop_market-stall_fish'] },
  { good: MILK, frames: ['shop_market-stall_milk'] },
  { good: BREAD, frames: ['shop_bakery'] },
  { good: CLOTH, frames: ['shop_draper_bolts', 'shop_draper_rail'] },
  { good: TOOLS, frames: ['work_smithy'] },
  { good: FUEL, frames: ['shop_fuel-store_shed', 'shop_fuel-store_stack'] },
];

// A village's general shop sells every good; a town's only those with no premises of their own trade.
export const GENERAL_FRAMES: readonly string[] = ['shop_general', 'shop_market-stall'];

// Bit g set for good g, BREAD (1) to FUEL (7).
export const EVERY_GOOD = (1 << (FUEL + 1)) - (1 << BREAD);

export interface Premises {
  // Index in the map's entities.
  entity: number;
  goods: number;
  doorX: number;
  doorY: number;
  // A stall's first worker keeps its counter in the open.
  stall: boolean;
  // Tiles its image hides, only for a stall.
  hiddenX?: number;
  hiddenY?: number;
  hiddenW?: number;
  hiddenH?: number;
}

const GOOD_OF_FRAME = new Map<string, number>();
for (const trade of TRADES) {
  for (const name of trade.frames) GOOD_OF_FRAME.set(`${SHEET}/${name}`, trade.good);
}
const GENERAL = new Set(GENERAL_FRAMES.map((name) => `${SHEET}/${name}`));

export function isSelling(premises: Premises, good: number): boolean {
  return ((premises.goods >> good) & 1) === 1;
}

function computeHiddenAbove(entity: MapEntity): Pick<Premises, 'hiddenX' | 'hiddenY' | 'hiddenW' | 'hiddenH'> {
  return { hiddenX: entity.x, hiddenY: entity.y - STALL_RISE_ROWS, hiddenW: entity.w, hiddenH: STALL_RISE_ROWS };
}

// One good's bit, EVERY_GOOD for a general frame, or 0.
function getGoodsOfFrame(frame: string): number {
  const good = GOOD_OF_FRAME.get(frame);
  if (good !== undefined) return 1 << good;
  return GENERAL.has(frame) ? EVERY_GOOD : 0;
}

// In entity order, which is reading order. The Smithy is a workplace entity, every other premises a shop.
export function listPremises(map: MapV1): Premises[] {
  const found: Premises[] = [];
  let ownTrade = 0;
  map.entities.forEach((entity, index) => {
    if (entity.kind !== ENTITY_SHOP && entity.kind !== ENTITY_WORKPLACE) return;
    const frame = map.frames[entity.frame];
    const goods = getGoodsOfFrame(frame);
    if (goods === 0) return;
    if (goods !== EVERY_GOOD) ownTrade |= goods;
    const stall = frame.startsWith(STALL_FRAME);
    found.push({ entity: index, goods, doorX: entity.doorX, doorY: entity.doorY, stall, ...(stall ? computeHiddenAbove(entity) : {}) });
  });
  const premises: Premises[] = [];
  for (const p of found) {
    const goods = p.goods === EVERY_GOOD ? EVERY_GOOD & ~ownTrade : p.goods;
    if (goods !== 0) premises.push({ ...p, goods });
  }
  return premises;
}

// Indexes of those selling a good, in order; firm row r of the good trades from the (r mod n)-th.
export function listSellers(premises: readonly Premises[], good: number): number[] {
  const sellers: number[] = [];
  premises.forEach((p, index) => {
    if (isSelling(p, good)) sellers.push(index);
  });
  return sellers;
}
