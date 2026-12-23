import { take, type Arena } from '../memory/arena.ts';
import { MAX_PREMISES, MAX_SITES } from './fields.ts';
import { RUN_BYTES } from './runs.ts';
import { NO_SITE } from './shops.ts';

// What a trip is for, kept as the blob's activity; the good fetched tells a food trip from a goods trip.
export const PURPOSE_WORK = 0;
export const PURPOSE_FOOD = 1;
export const PURPOSE_GOODS = 2;

// Why a blob does what it does (M3.2 Ruling 3); the phase says where and how it is. The last five are free time
// (life/choose.ts). A VISIT indoors is PHASE_ASLEEP, and at an empty house's door PHASE_STAYING.
export const ACTIVITY_SLEEP = 0;
export const ACTIVITY_WORK = 1;
export const ACTIVITY_FETCH = 2;
export const ACTIVITY_EAT = 3;
export const ACTIVITY_STAY = 4;
export const ACTIVITY_DOORSTEP = 5;
export const ACTIVITY_PLAZA = 6;
export const ACTIVITY_GREEN = 7;
export const ACTIVITY_VISIT = 8;

// ASLEEP is indoors at home, and LEAVING too, with the trip's runs already in the row. The others stand until endTick, or
// walk from GOING on: out along the runs, or home along them backwards.
export const PHASE_ASLEEP = 0;
export const PHASE_LEAVING = 1;
export const PHASE_WORKING = 2;
export const PHASE_KEEPING = 3;
export const PHASE_BUYING = 4;
export const PHASE_EATING = 5;
export const PHASE_STAYING = 6;
export const PHASE_GOING = 7;
export const PHASE_COMING = 8;
export const FIRST_WALKING = PHASE_GOING;

export function isIndoorsPhase(phase: number): boolean {
  return phase <= PHASE_WORKING;
}

// A worker walking home holds none.
export function findCarriedGood(phase: number, good: number): number {
  return phase === PHASE_COMING || phase === PHASE_EATING ? good : 0;
}

// The errand row is 73 bytes, with two columns the economy day fills. At the arena's end, so no offset moved (M2.7 Ruling 5).
export interface Errands {
  readonly capacity: number;
  // The firm row + 1 of the first food and goods firm the blob bought from today, or 0. Trips read them, so money still moves
  // in the economy window (Ruling 2).
  readonly dayFood: Int32Array;
  readonly dayGoods: Int32Array;
  readonly phase: Uint8Array;
  // ACTIVITY_*.
  readonly activity: Uint8Array;
  readonly good: Uint8Array;
  // Index in the town's sites.
  readonly shop: Uint8Array;
  readonly run: Uint8Array;
  // Absolute tick; while walking, the end of the current run.
  readonly endTick: Int32Array;
  // RUN_BYTES a blob, heading and length pairs from home.
  readonly runs: Uint8Array;
  // The blob + 1 behind each stall's counter, or 0. A keeper gone home leaves a stale name, which is ignored.
  readonly keeper: Int32Array;
  // The hash's region, dayFood to keeper, counted only while a town has streets.
  readonly byteOffset: number;
  readonly byteLength: number;
  // Written when the streets open, outside the hash: premises first, then leisure sites. siteTile is where each site's field
  // floods from. firmShop is the premises + 1 a firm row trades from, or 0.
  readonly siteKind: Uint8Array;
  readonly siteX: Int32Array;
  readonly siteY: Int32Array;
  readonly shopStall: Uint8Array;
  readonly firmShop: Uint8Array;
  // y * width + x of each blob's home door, outside the hash.
  readonly homeCell: Int32Array;
  // The whole store, to empty at a switch in one fill.
  readonly bytes: Uint8Array;
}

export function countSites(errands: Errands): number {
  let sites = 0;
  while (sites < MAX_SITES && errands.siteKind[sites] !== NO_SITE) sites++;
  return sites;
}

export function createErrands(arena: Arena, agents: number, firms: number): Errands {
  const dayFood = take(arena, Int32Array, agents, false);
  const dayGoods = take(arena, Int32Array, agents, false);
  const phase = take(arena, Uint8Array, agents, false);
  const activity = take(arena, Uint8Array, agents, false);
  const good = take(arena, Uint8Array, agents, false);
  const shop = take(arena, Uint8Array, agents, false);
  const run = take(arena, Uint8Array, agents, false);
  const endTick = take(arena, Int32Array, agents, false);
  const runs = take(arena, Uint8Array, agents * RUN_BYTES, false);
  const keeper = take(arena, Int32Array, MAX_PREMISES, false);
  const hashed = arena.top - dayFood.byteOffset;
  const siteKind = take(arena, Uint8Array, MAX_SITES, false);
  const siteX = take(arena, Int32Array, MAX_SITES, false);
  const siteY = take(arena, Int32Array, MAX_SITES, false);
  const shopStall = take(arena, Uint8Array, MAX_PREMISES, false);
  const firmShop = take(arena, Uint8Array, firms, false);
  const homeCell = take(arena, Int32Array, agents, false);
  return {
    capacity: agents,
    dayFood,
    dayGoods,
    phase,
    activity,
    good,
    shop,
    run,
    endTick,
    runs,
    keeper,
    byteOffset: dayFood.byteOffset,
    byteLength: hashed,
    siteKind,
    siteX,
    siteY,
    shopStall,
    firmShop,
    homeCell,
    bytes: new Uint8Array(arena.memory.buffer, dayFood.byteOffset, arena.top - dayFood.byteOffset),
  };
}
