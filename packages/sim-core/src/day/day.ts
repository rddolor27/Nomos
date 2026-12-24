import { stepAwayTowns } from '../spawn/away.ts';
import type { Homes } from '../spawn/homes.ts';
import { canSeatTown, switchTown } from '../spawn/switch.ts';
import { canFitStreets } from '../street/open.ts';
import { NO_SHOPS, type Shops } from '../street/shops.ts';
import { getDay, getDayOfMonth, getDayOfYear, getMonth, getYear } from '../time/calendar.ts';
import type { Ground } from '../world/ground.ts';
import { INPUT_CAPACITY, INPUT_FOCUS, INPUT_LAYOFFS } from '../world/inputs.ts';
import { openDayWindow } from './slices.ts';
import { rekeyStride } from './stride.ts';
import { DAY_LAYOFFS, FOCUS_PENDING, MAX_TOWNS, NO_PLACE, TICK, TOWN, type World } from '../world/world.ts';

const LOGGED = 0;
const APPLIED = 1;
// The log's a column and the DAY_LAYOFFS slot are Int32Arrays, which wrap past this.
const MAX_INT32 = 0x7fff_ffff;

export function logInput(world: World, kind: number, a: number, b: number): boolean {
  const log = world.inputs;
  const n = log.cursor[LOGGED];
  if (n >= INPUT_CAPACITY) return false;
  log.tick[n] = world.globals[TICK];
  log.kind[n] = kind;
  log.a[n] = a;
  log.b[n] = b;
  log.cursor[LOGGED] = n + 1;
  return true;
}

export function logFocus(world: World, settlement: number): boolean {
  return logInput(world, INPUT_FOCUS, settlement, 0);
}

// Logs the focus input and keeps the town it names in one call, so no checkpoint falls between them; a later request the
// same day wins (M2.2c Ruling 2). Returns false when refused: no town, no ledger row, seats or streets too small, or a
// full log. Lives here because switch.ts may not import this file.
export function requestTown(world: World, place: number, ground: Ground, homes: Homes, shops: Shops = NO_SHOPS): boolean {
  if (world.globals[TOWN] !== 1 || !Number.isInteger(place) || place < 0 || place >= MAX_TOWNS) return false;
  if (!canSeatTown(world, place, homes) || !canFitStreets(world, ground, shops) || !logFocus(world, place)) return false;
  attachTown(world, place, ground, homes, shops);
  return true;
}

// Ground, homes and shops are not in the arena, so a restored world must attach them again before the boundary, which
// throws without them. shops has no default, so a restore cannot silently spawn a town with no streets.
export function attachTown(world: World, place: number, ground: Ground, homes: Homes, shops: Shops): void {
  const request = world.request;
  request.place = place;
  request.ground = ground;
  request.homes = homes;
  request.shops = shops;
  world.focus[FOCUS_PENDING] = place;
}

// A count under 1 would cancel other layoffs in the boundary's sum, and one past the largest int32 would wrap into one.
export function logLayoffs(world: World, people: number): boolean {
  if (people < 1 || people > MAX_INT32) return false;
  return logInput(world, INPUT_LAYOFFS, people, 0);
}

// Inputs wait so every replay applies them at the same tick, in log order (R4 §3.3). A focus lands before the window
// opens, so the day's slices run over its town.
export function runDayBoundary(world: World): void {
  const log = world.inputs;
  const logged = log.cursor[LOGGED];
  let layoffs = 0;
  let focused = false;
  let focus = NO_PLACE;
  for (let n = log.cursor[APPLIED]; n < logged; n++) {
    const kind = log.kind[n];
    if (kind === INPUT_FOCUS) {
      focused = true;
      focus = log.a[n];
    } else if (kind === INPUT_LAYOFFS) layoffs = Math.min(layoffs + log.a[n], MAX_INT32);
  }
  log.cursor[APPLIED] = logged;
  world.globals[DAY_LAYOFFS] = layoffs;
  const day = getDay(world.globals[TICK]);
  if (focused) applyFocus(world, focus);
  advanceAwayTowns(world, day);
  if (getDayOfYear(day) === 0) rekeyStride(world.stride, world.seed, getYear(day));
  openDayWindow(world);
}

// In a town the focus is a switch; elsewhere it sets the watched settlement.
function applyFocus(world: World, place: number): void {
  if (world.globals[TOWN] === 1) switchTown(world, place);
  else world.focus[0] = place;
}

// Away towns step after any switch, so the town just left is stepped and the one entered is not (M2.2c Ruling 8).
function advanceAwayTowns(world: World, day: number): void {
  if (world.globals[TOWN] !== 1 || day === 0 || getDayOfMonth(day) !== 0) return;
  stepAwayTowns(world.townRecords, world.focus[0], world.seed, getMonth(day), world.recordRow);
}
