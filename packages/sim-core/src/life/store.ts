import { take, type Arena } from '../memory/arena.ts';
import { drawBelow3 } from '../random/draw.ts';
import { LIFE_DRAW } from '../random/streams.ts';
import type { Ground } from '../world/ground.ts';
import { MAX_FIELD_CELLS, MAX_SITES } from '../street/fields.ts';
import type { Shops } from '../street/shops.ts';

// M3.2 Ruling 1: levels from 0, met, to 65,535, a blob at a time in Life.needs.
export const NEEDS = 4;
export const NEED_HUNGER = 0;
export const NEED_REST = 1;
export const NEED_FUN = 2;
export const NEED_COMPANY = 3;

// The need + 1 that drove a free-time choice, or 0.
export const REASON_NONE = 0;

// Slots a blob in friendId and friendStrength (M3.2 Ruling 4).
export const FRIENDS = 6;

// A mailbox cell is 2 x 2 tiles; no ground buildFields accepts has more (at most 5,002, computed over every size).
export const MAIL_CELLS = (MAX_FIELD_CELLS >> 2) + 129;

// Last chat pass: blobs that looked, most candidates a look checked, pairs made.
export const TALLY_LOOKED = 0;
export const TALLY_CHECKED = 1;
export const TALLY_PAIRED = 2;
const TALLIES = 3;

// A Life.holds cell hidden by a site's image; other values count holders and never reach it.
export const CELL_HIDDEN = 255;

// M3.2 Ruling 5: columns at the arena's end, so no offset moved; the first group is hashed only while a town has streets.
// No rule reads a look, culture or wallet to make a trait.
export interface Life {
  readonly capacity: number;
  // At i * NEEDS + NEED_*.
  readonly needs: Uint16Array;
  // Absolute tick the needs last settled.
  readonly settleTick: Int32Array;
  readonly sociable: Uint8Array;
  readonly homebody: Uint8Array;
  readonly restless: Uint8Array;
  // REASON_NONE, or need + 1.
  readonly reason: Uint8Array;
  // Blobs standing at each site, plaza and greens only.
  readonly crowd: Int32Array;
  // The current or last chat: its absolute end tick and partner + 1. Never cleared (M3.2 Ruling 3).
  readonly chatUntil: Int32Array;
  readonly chatWith: Int32Array;
  // The held doorstep seat or site spot, plus one; 0 for none.
  readonly seat: Int32Array;
  // Chat mailbox per 2 x 2 cell: the last lone looker + 1 (or 0) and the tick it looked.
  readonly mailBlob: Int32Array;
  readonly mailTick: Int32Array;
  // Per ground cell (y * width + x): CELL_HIDDEN, or the number of blobs holding it.
  readonly holds: Uint8Array;
  // FRIENDS slots at i * FRIENDS + slot: other + 1 (0 free) and strength 1-255 (0 free).
  readonly friendId: Int32Array;
  readonly friendStrength: Uint8Array;
  // The host's blob + 1, from setting out to starting home.
  readonly host: Int32Array;
  // The hash's region, needs to host.
  readonly byteOffset: number;
  readonly byteLength: number;
  // Each site's covered tiles, written at street open, outside the hash.
  readonly areaX: Int32Array;
  readonly areaY: Int32Array;
  readonly areaW: Int32Array;
  readonly areaH: Int32Array;
  // Household members besides the blob, written at street open, outside the hash.
  readonly housemates: Uint8Array;
  // Blobs found free this tick; empty between ticks and unhashed, since rows say who is due.
  readonly due: Int32Array;
  readonly dueCount: Int32Array;
  // TALLY_*, rewritten each chat pass, outside the hash.
  readonly tally: Int32Array;
  // Every byte of the store, for one fill at a switch.
  readonly bytes: Uint8Array;
}

export function createLife(arena: Arena, agents: number): Life {
  const needs = take(arena, Uint16Array, agents * NEEDS, false);
  const settleTick = take(arena, Int32Array, agents, false);
  const sociable = take(arena, Uint8Array, agents, false);
  const homebody = take(arena, Uint8Array, agents, false);
  const restless = take(arena, Uint8Array, agents, false);
  const reason = take(arena, Uint8Array, agents, false);
  const crowd = take(arena, Int32Array, MAX_SITES, false);
  const chatUntil = take(arena, Int32Array, agents, false);
  const chatWith = take(arena, Int32Array, agents, false);
  const seat = take(arena, Int32Array, agents, false);
  const mailBlob = take(arena, Int32Array, MAIL_CELLS, false);
  const mailTick = take(arena, Int32Array, MAIL_CELLS, false);
  const holds = take(arena, Uint8Array, MAX_FIELD_CELLS, false);
  const friendId = take(arena, Int32Array, agents * FRIENDS, false);
  const friendStrength = take(arena, Uint8Array, agents * FRIENDS, false);
  const host = take(arena, Int32Array, agents, false);
  const hashed = arena.top - needs.byteOffset;
  const areaX = take(arena, Int32Array, MAX_SITES, false);
  const areaY = take(arena, Int32Array, MAX_SITES, false);
  const areaW = take(arena, Int32Array, MAX_SITES, false);
  const areaH = take(arena, Int32Array, MAX_SITES, false);
  const housemates = take(arena, Uint8Array, agents, false);
  const due = take(arena, Int32Array, agents, false);
  const dueCount = take(arena, Int32Array, 1, false);
  const tally = take(arena, Int32Array, TALLIES, false);
  return {
    capacity: agents,
    needs,
    settleTick,
    sociable,
    homebody,
    restless,
    reason,
    crowd,
    chatUntil,
    chatWith,
    seat,
    mailBlob,
    mailTick,
    holds,
    friendId,
    friendStrength,
    host,
    byteOffset: needs.byteOffset,
    byteLength: hashed,
    areaX,
    areaY,
    areaW,
    areaH,
    housemates,
    due,
    dueCount,
    tally,
    bytes: new Uint8Array(arena.memory.buffer, needs.byteOffset, arena.top - needs.byteOffset),
  };
}

// A town opens mid-mood: fun and company start keyed between 1/8 and 5/8, hunger and rest at 0.
const START_FUN = 4;
const START_COMPANY = 5;
const START_FLOOR = 8_192;
const START_SPAN = 32_768;

// Clipped to the ground.
function hideSiteGround(life: Life, shops: Shops, ground: Ground, site: number): void {
  const left = Math.max(0, shops.hiddenX[site]);
  const top = Math.max(0, shops.hiddenY[site]);
  const right = Math.min(ground.width, shops.hiddenX[site] + shops.hiddenW[site]);
  const bottom = Math.min(ground.height, shops.hiddenY[site] + shops.hiddenH[site]);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) life.holds[y * ground.width + x] = CELL_HIDDEN;
  }
}

// Settle tick is now, so the first settle counts from street open, not tick 0.
export function openLife(life: Life, shops: Shops, ground: Ground, blobs: number, tick: number, seed: number): void {
  for (let s = 0; s < shops.count; s++) {
    life.areaX[s] = shops.areaX[s];
    life.areaY[s] = shops.areaY[s];
    life.areaW[s] = shops.areaW[s];
    life.areaH[s] = shops.areaH[s];
    hideSiteGround(life, shops, ground, s);
  }
  life.settleTick.fill(tick, 0, blobs);
  for (let blob = 0; blob < blobs; blob++) {
    life.needs[blob * NEEDS + NEED_FUN] = START_FLOOR + drawBelow3(seed, LIFE_DRAW, blob, tick, START_FUN, START_SPAN);
    life.needs[blob * NEEDS + NEED_COMPANY] = START_FLOOR + drawBelow3(seed, LIFE_DRAW, blob, tick, START_COMPANY, START_SPAN);
  }
}
