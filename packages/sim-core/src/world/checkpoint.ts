import { TIER_AGENTS, TIER_MEMORY_BYTES, type Tier } from '../memory/tiers.ts';
import { mixToUint32 } from '../random/draw.ts';
import { LEDGER_FIELDS, countPopulationAt } from '../spawn/record.ts';
import type { Ground } from './ground.ts';
import { GOODS, MAX_TOWNS, STREETS, TOWN, layoutWorld, type World } from './world.ts';

const NO_SKIP: readonly ArrayBufferView[] = [];
const ROW_BYTES = LEDGER_FIELDS * Float64Array.BYTES_PER_ELEMENT;

export function hashState(world: World): number {
  return hashStateExcept(world, NO_SKIP);
}

// A region starting where a skipped view does is left out (R8). The goods, errand and life stores count only while their
// globals flag is 1, so worlds without them hash as before (M2.4, M2.7, M3.2). Making a view is fine: the hash never runs
// inside step.
export function hashStateExcept(world: World, skip: readonly ArrayBufferView[]): number {
  const words = new Uint32Array(world.arena.memory.buffer);
  const regions = world.arena.canonical;
  let h = 0;
  for (let r = 0; r < regions.length; r += 2) {
    if (isViewStart(regions[r], skip)) continue;
    h = mixRegion(words, h, regions[r], regions[r + 1]);
  }
  const goods = world.goods;
  if (world.globals[GOODS] === 1 && !isViewStart(goods.byteOffset, skip)) {
    h = mixRegion(words, h, goods.byteOffset, goods.byteLength);
  }
  h = mixStreets(world, words, h, skip);
  if (world.globals[TOWN] === 1 && !isViewStart(world.townRecords.byteOffset, skip)) h = mixTowns(world, words, h);
  return h;
}

function mixStreets(world: World, words: Uint32Array, from: number, skip: readonly ArrayBufferView[]): number {
  if (world.globals[STREETS] !== 1) return from;
  const { errands, life } = world;
  let h = from;
  if (!isViewStart(errands.byteOffset, skip)) h = mixRegion(words, h, errands.byteOffset, errands.byteLength);
  if (!isViewStart(life.byteOffset, skip)) h = mixRegion(words, h, life.byteOffset, life.byteLength);
  return h;
}

// Only visited rows, and the live town once a row is held, so a town that never switched hashes as before the table.
function mixTowns(world: World, words: Uint32Array, from: number): number {
  const rows = world.townRecords;
  let h = from;
  let visited = 0;
  for (let town = 0; town < MAX_TOWNS; town++) {
    const first = town * LEDGER_FIELDS;
    if (countPopulationAt(rows, first) === 0) continue;
    h = mixRegion(words, mixToUint32(h ^ town), rows.byteOffset + first * Float64Array.BYTES_PER_ELEMENT, ROW_BYTES);
    visited++;
  }
  return visited === 0 ? from : mixToUint32(h ^ world.focus[0]);
}

function mixRegion(words: Uint32Array, from: number, byteOffset: number, byteLength: number): number {
  let h = from;
  const end = (byteOffset + byteLength) / 4;
  for (let word = byteOffset / 4; word < end; word++) h = mixToUint32(h ^ words[word]);
  return h;
}

function isViewStart(byteOffset: number, views: readonly ArrayBufferView[]): boolean {
  for (let v = 0; v < views.length; v++) if (views[v].byteOffset === byteOffset) return true;
  return false;
}

export function takeCheckpoint(world: World): ArrayBuffer {
  return world.arena.memory.buffer.slice(0, world.arena.top);
}

export function restoreWorld(seed: number, tier: Tier, state: ArrayBuffer, ground?: Ground): World {
  const world = layoutWorld(seed, tier, TIER_AGENTS[tier], TIER_MEMORY_BYTES[tier], ground);
  if (state.byteLength !== world.arena.top) {
    throw new RangeError(`a ${tier} checkpoint holds ${world.arena.top} bytes, not ${state.byteLength}`);
  }
  new Uint8Array(world.arena.memory.buffer).set(new Uint8Array(state));
  return world;
}
