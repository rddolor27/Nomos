import { MAX_HOUSEHOLD } from '../households/store.ts';
import { floorDiv } from '../maths/int.ts';
import { shuffleByKey } from '../random/shuffle.ts';
import { SPAWN_DRAW } from '../random/streams.ts';
import { openCells, type Ground } from '../world/ground.ts';
import { LEDGER_HOUSEHOLDS, countPopulation } from './record.ts';

// SPAWN_DRAW purpose; spawn's own start at 1.
export const HOME_ORDER = 0;
const STAND_IN_BEDS = 6;

// A MapV1 home entity fits, so sim-core never imports sim-protocol.
export interface HomeSite {
  readonly doorX: number;
  readonly doorY: number;
  readonly capacity: number;
}

// Doors in tiles. Homes are an input, outside the arena; order and room are scratch.
export interface Homes {
  readonly count: number;
  readonly doorX: Int32Array;
  readonly doorY: Int32Array;
  readonly capacity: Int32Array;
  readonly order: Int32Array;
  readonly room: Int32Array;
}

function createHomeColumns(count: number): Homes {
  return {
    count,
    doorX: new Int32Array(count),
    doorY: new Int32Array(count),
    capacity: new Int32Array(count),
    order: new Int32Array(count),
    room: new Int32Array(count),
  };
}

export function createHomes(sites: readonly HomeSite[]): Homes {
  const homes = createHomeColumns(sites.length);
  for (let i = 0; i < sites.length; i++) {
    homes.doorX[i] = sites[i].doorX;
    homes.doorY[i] = sites[i].doorY;
    homes.capacity[i] = sites[i].capacity;
  }
  return homes;
}

// For CLI, tests and bench: count homes of 6 beds spread over open cells.
export function createStandInHomes(ground: Ground, count: number): Homes {
  const homes = createHomeColumns(count);
  const cells = openCells(ground);
  for (let i = 0; i < count; i++) {
    const cell = cells[floorDiv(i * cells.length, count)];
    homes.doorX[i] = cell % ground.width;
    homes.doorY[i] = floorDiv(cell, ground.width);
    homes.capacity[i] = STAND_IN_BEDS;
  }
  return homes;
}

// One bed a person: homes of 6, the last taking the rest.
export function createStandInTownHomes(ground: Ground, people: number): Homes {
  const homes = createStandInHomes(ground, floorDiv(people + STAND_IN_BEDS - 1, STAND_IN_BEDS));
  homes.capacity[homes.count - 1] -= homes.count * STAND_IN_BEDS - people;
  return homes;
}

export function countBeds(homes: Homes): number {
  let beds = 0;
  for (let i = 0; i < homes.count; i++) beds += homes.capacity[i];
  return beds;
}

export function findLargestHome(homes: Homes): number {
  let largest = 0;
  for (let i = 0; i < homes.count; i++) largest = Math.max(largest, homes.capacity[i]);
  return largest;
}

// Returns homes.count if none has room.
function findFirstWithRoom(s: number, from: number, homes: Homes): number {
  const { order, room } = homes;
  let cursor = from;
  while (cursor < homes.count && room[order[cursor]] < s) cursor++;
  return cursor;
}

// Largest households sit first; within a size room only shrinks, so one cursor serves them all.
function seatHouseholdsOfSize(s: number, size: Uint8Array, count: number, home: Int32Array, homes: Homes): void {
  const { order, room } = homes;
  let cursor = 0;
  for (let h = 0; h < count; h++) {
    if (size[h] !== s) continue;
    cursor = findFirstWithRoom(s, cursor, homes);
    if (cursor === homes.count) throw new RangeError(`no home has room for a household of ${s}`);
    const chosen = order[cursor];
    home[h] = chosen;
    room[chosen] -= s;
  }
}

function prepareHomes(homes: Homes, seed: number, key: number): void {
  shuffleByKey(homes.order, homes.count, seed, SPAWN_DRAW, key, HOME_ORDER);
  homes.room.set(homes.capacity);
}

// key is draw2(seed, SPAWN_DRAW, settlement, day).
export function seatHouseholds(
  size: Uint8Array,
  count: number,
  home: Int32Array,
  homes: Homes,
  seed: number,
  key: number,
): void {
  prepareHomes(homes, seed, key);
  for (let s = MAX_HOUSEHOLD; s >= 1; s--) seatHouseholdsOfSize(s, size, count, home, homes);
}

// Returns how many of `wanted` found room.
function takeRoom(s: number, wanted: number, homes: Homes): number {
  const { order, room } = homes;
  let cursor = 0;
  let taken = 0;
  while (taken < wanted) {
    cursor = findFirstWithRoom(s, cursor, homes);
    if (cursor === homes.count) break;
    room[order[cursor]] -= s;
    taken++;
  }
  return taken;
}

// Turns households the homes cannot seat into one-person households, largest first, keeping the people. key must be
// spawnFromLedger's, since home order decides what fits.
export function fitHouseholds(record: Float64Array, homes: Homes, seed: number, key: number): void {
  const people = countPopulation(record);
  prepareHomes(homes, seed, key);
  let seated = 0;
  for (let s = MAX_HOUSEHOLD; s >= 2; s--) {
    const fitting = takeRoom(s, record[LEDGER_HOUSEHOLDS + s - 1], homes);
    record[LEDGER_HOUSEHOLDS + s - 1] = fitting;
    seated += s * fitting;
  }
  record[LEDGER_HOUSEHOLDS] = people - seated;
}
