import { take, type Arena } from '../memory/arena.ts';
import { drawBelow3 } from '../random/draw.ts';
import { LIFE_DRAW } from '../random/streams.ts';
import type { Ground } from '../world/ground.ts';
import { MAX_FIELD_CELLS, MAX_SITES } from '../street/fields.ts';
import type { Shops } from '../street/shops.ts';

// M3.2 Ruling 1: a need level runs from 0, met, to 65,535.
export const NEEDS = 4;
export const NEED_HUNGER = 0;
export const NEED_REST = 1;
export const NEED_FUN = 2;
export const NEED_COMPANY = 3;

export const REASON_NONE = 0;

export const FRIENDS = 6;

// A mailbox cell is 2 x 2 tiles; no ground buildFields accepts has more (at most 5,002, computed over every size).
export const MAIL_CELLS = (MAX_FIELD_CELLS >> 2) + 129;

export const TALLY_LOOKED = 0;
export const TALLY_CHECKED = 1;
export const TALLY_PAIRED = 2;
const TALLIES = 3;

export const CELL_HIDDEN = 255;

// M3.2 Ruling 5: columns at the arena's end, so no offset moved; the first group is hashed only while a town has streets.
// No rule reads a look, culture or wallet to make a trait.
export interface Life {
  readonly capacity: number;
  readonly needs: Uint16Array;
  readonly settleTick: Int32Array;
  readonly sociable: Uint8Array;
  readonly homebody: Uint8Array;
  readonly restless: Uint8Array;
  // reason is REASON_NONE or need + 1; chatWith, seat, mailBlob, friendId and host are index + 1, 0 for none.
  readonly reason: Uint8Array;
  // Blobs standing at each site, plaza and greens only.
  readonly crowd: Int32Array;
  // chatUntil and chatWith are never cleared (M3.2 Ruling 3).
  readonly chatUntil: Int32Array;
  readonly chatWith: Int32Array;
  readonly seat: Int32Array;
  readonly mailBlob: Int32Array;
  readonly mailTick: Int32Array;
  // Per ground cell (y * width + x): CELL_HIDDEN, or the number of blobs holding it.
  readonly holds: Uint8Array;
  readonly friendId: Int32Array;
  readonly friendStrength: Uint8Array;
  readonly host: Int32Array;
  readonly byteOffset: number;
  readonly byteLength: number;
  // From here on, outside the hash.
  readonly areaX: Int32Array;
  readonly areaY: Int32Array;
  readonly areaW: Int32Array;
  readonly areaH: Int32Array;
  readonly housemates: Uint8Array;
  readonly due: Int32Array;
  readonly dueCount: Int32Array;
  readonly tally: Int32Array;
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

function hideSiteGround(life: Life, shops: Shops, ground: Ground, site: number): void {
  const left = Math.max(0, shops.hiddenX[site]);
  const top = Math.max(0, shops.hiddenY[site]);
  const right = Math.min(ground.width, shops.hiddenX[site] + shops.hiddenW[site]);
  const bottom = Math.min(ground.height, shops.hiddenY[site] + shops.hiddenH[site]);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) life.holds[y * ground.width + x] = CELL_HIDDEN;
  }
}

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
