import { drawBelow3 } from '../random/draw.ts';
import { LIFE_DRAW } from '../random/streams.ts';
import { TICKS_PER_DAY, getDay } from '../time/calendar.ts';
import { toTile } from '../world/ground.ts';
import type { World } from '../world/world.ts';
import {
  ACTIVITY_DOORSTEP,
  ACTIVITY_STAY,
  PHASE_ASLEEP,
  PHASE_COMING,
  PHASE_LEAVING,
  PHASE_STAYING,
} from '../street/errands.ts';
import { UNREACHED } from '../street/fields.ts';
import { NO_HUB, planLeg } from '../street/legs.ts';
import { clearRuns, halt, countPathTicks, placeAtCentre, placeAtSpot, countRowRuns, snapToTile, startRun } from '../street/motion.ts';
import { RUN_BYTES } from '../street/runs.ts';
import { settleNeeds } from './needs.ts';
import { NO_CELL, holdCell, findLeastHeldCell, releaseCell } from './seats.ts';
import { REASON_NONE, type Life } from './store.ts';

// Free time (M3.2 Ruling 3). Every choice ends, way home included, by 21:30, half an hour before the 22:00 every trip
// is home by, which leaves room for chats.
export const LIFE_END_MINUTE = 1_290;
export const MIN_STAY_TICKS = 30;
export const MAX_STAY_TICKS = 120;
const STAY_SPAN = MAX_STAY_TICKS - MIN_STAY_TICKS + 1;

// LIFE_DRAW purposes, keyed (blob, tick, purpose).
export const DRAW_PICK = 0;
const DRAW_STAY = 1;
const DRAW_SPOT = 2;
const DRAW_FACING = 3;
// After life/store.ts's 4 and 5 and chat.ts's 6.
const DRAW_SEAT = 7;
const WALK_BLOCKED = 0;
// placeAtSpot reads 24 bits, and a draw of 2^31 or more would be a heap number in a tick.
const SPOT_VALUES = 1 << 24;
const FACINGS = 4;

// The last tick a choice made at `tick` may run to.
export function computeLifeEndTick(tick: number): number {
  return getDay(tick) * TICKS_PER_DAY + LIFE_END_MINUTE;
}

// Waits indoors for the life system, which chooses this same tick. The row stays due, and the reason is cleared so a
// blob that wakes before the streets open does not show the evening's.
export function parkFree(world: World, blob: number, tick: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, blob, tick);
  life.reason[blob] = REASON_NONE;
  errands.phase[blob] = PHASE_ASLEEP;
  errands.activity[blob] = ACTIVITY_STAY;
  errands.good[blob] = 0;
  errands.endTick[blob] = tick;
  const listed = life.dueCount[0];
  life.due[listed] = blob;
  life.dueCount[0] = listed + 1;
}

function drawStayTicks(world: World, blob: number, tick: number, left: number): number {
  const wanted = MIN_STAY_TICKS + drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_STAY, STAY_SPAN);
  return Math.max(1, Math.min(wanted, left));
}

export function stayIn(world: World, blob: number, tick: number, left: number): void {
  world.errands.endTick[blob] = tick + drawStayTicks(world, blob, tick, left);
}

function moveToCellCentre(world: World, blob: number, cell: number): void {
  const tileX = cell % world.ground.width;
  placeAtCentre(world, blob, tileX, (cell - tileX) / world.ground.width);
}

// Alone in a cell the blob stands at its centre; sharing, at a keyed point so blobs do not stack.
function standInCell(world: World, blob: number, tick: number, cell: number): void {
  const tileX = cell % world.ground.width;
  const tileY = (cell - tileX) / world.ground.width;
  if (world.life.holds[cell] <= 1) placeAtCentre(world, blob, tileX, tileY);
  else placeAtSpot(world, blob, tileX, tileY, drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_SPOT, SPOT_VALUES));
  halt(world, blob, drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_FACING, FACINGS));
}

// Tiles each way from the door that make a house's front; wider would seat a walled home's blobs beyond its walls.
const FRONT_REACH = 1;

// The least held tile of the front, else the door's own.
function findFrontSeat(world: World, blob: number, tick: number): number {
  const { ground, errands, life } = world;
  const { width, height } = ground;
  const door = errands.homeCell[blob];
  const doorX = door % width;
  const doorY = (door - doorX) / width;
  const left = Math.max(0, doorX - FRONT_REACH);
  const top = Math.max(0, doorY - FRONT_REACH);
  const across = Math.min(width, doorX + FRONT_REACH + 1) - left;
  const rows = Math.min(height, doorY + FRONT_REACH + 1) - top;
  const first = drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_SEAT, across * rows);
  const seat = findLeastHeldCell(life.holds, ground.walk, 0, WALK_BLOCKED, width, left, top, across, rows, first);
  return seat === NO_CELL ? door : seat;
}

export function sitOnDoorstep(world: World, blob: number, tick: number, left: number): void {
  const { errands, life } = world;
  const seat = findFrontSeat(world, blob, tick);
  holdCell(life, seat);
  life.seat[blob] = seat + 1;
  standInCell(world, blob, tick, seat);
  errands.phase[blob] = PHASE_STAYING;
  errands.activity[blob] = ACTIVITY_DOORSTEP;
  errands.endTick[blob] = tick + drawStayTicks(world, blob, tick, left);
}

// How far from a site's door blobs stand. Spread over all of Highcourt's 28-wide plaza they seldom met: 160 plaza chats
// over day 0 of ten seeds against 98 (measured).
export const CLUSTER_X = 6;
export const CLUSTER_Y = 5;

// The least held walkable, visible tile near the door that the site's field reaches, else the door.
function findSpotCell(world: World, site: number, blob: number, tick: number): number {
  const { fields, ground, life, errands } = world;
  const { width, height } = ground;
  const doorX = errands.siteX[site];
  const doorY = errands.siteY[site];
  const left = Math.max(life.areaX[site], doorX - CLUSTER_X);
  const top = Math.max(life.areaY[site], doorY - CLUSTER_Y);
  const across = Math.min(life.areaX[site] + life.areaW[site], doorX + CLUSTER_X + 1) - left;
  const rows = Math.min(life.areaY[site] + life.areaH[site], doorY + CLUSTER_Y + 1) - top;
  if (across < 1 || rows < 1) return doorY * width + doorX;
  const first = drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_SPOT, across * rows);
  const cell = findLeastHeldCell(life.holds, fields, site * width * height, UNREACHED, width, left, top, across, rows, first);
  return cell === NO_CELL ? doorY * width + doorX : cell;
}

// Returns false when there is no leg (cut off, over 32 runs, already there) or no time to walk out, stay and return.
// The runs stay for the walk home, backward, and the spot is held until the stay ends.
export function startOuting(world: World, blob: number, tick: number, site: number, activity: number, sites: number): boolean {
  const { agents, errands, fields, ground, life } = world;
  const base = blob * RUN_BYTES;
  const from = toTile(agents.y[blob]) * ground.width + toTile(agents.x[blob]);
  const spot = findSpotCell(world, site, blob, tick);
  const count = planLeg(fields, ground.width, ground.height, errands.siteX, errands.siteY, sites, from, spot, NO_HUB, errands.runs, base);
  if (count <= 0) return false;
  const way = countPathTicks(errands.runs, base, count);
  if (1 + 2 * way + MIN_STAY_TICKS > computeLifeEndTick(tick) - tick) {
    clearRuns(errands.runs, blob);
    return false;
  }
  holdCell(life, spot);
  life.seat[blob] = spot + 1;
  errands.phase[blob] = PHASE_LEAVING;
  errands.activity[blob] = activity;
  errands.shop[blob] = site;
  errands.good[blob] = 0;
  errands.endTick[blob] = tick + 1;
  return true;
}

export function startStaying(world: World, blob: number, tick: number): void {
  const { agents, errands, life, ground } = world;
  settleNeeds(life, errands, blob, tick);
  standInCell(world, blob, tick, toTile(agents.y[blob]) * ground.width + toTile(agents.x[blob]));
  errands.phase[blob] = PHASE_STAYING;
  life.crowd[errands.shop[blob]]++;
  const base = blob * RUN_BYTES;
  const home = countPathTicks(errands.runs, base, countRowRuns(errands.runs, base));
  errands.endTick[blob] = tick + drawStayTicks(world, blob, tick, computeLifeEndTick(tick) - tick - home);
}

// Returns the cell given up, or NO_CELL.
function giveUpSeat(life: Life, blob: number): number {
  const cell = life.seat[blob] - 1;
  if (cell === NO_CELL) return NO_CELL;
  releaseCell(life, cell);
  life.seat[blob] = 0;
  return cell;
}

// A chat may have moved the blob off its tile.
export function endStay(world: World, blob: number, tick: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, blob, tick);
  const seat = giveUpSeat(life, blob);
  if (errands.activity[blob] === ACTIVITY_DOORSTEP) {
    if (seat !== NO_CELL) moveToCellCentre(world, blob, errands.homeCell[blob]);
    parkFree(world, blob, tick);
    return;
  }
  life.crowd[errands.shop[blob]]--;
  if (seat === NO_CELL) snapToTile(world, blob);
  else moveToCellCentre(world, blob, seat);
  startRun(world, blob, tick, countRowRuns(errands.runs, blob * RUN_BYTES) - 1, true);
  errands.phase[blob] = PHASE_COMING;
}

// Goes in with a guest; the end tick stays for the visit to move (visits.ts).
export function goIndoors(world: World, blob: number): void {
  const { errands, life } = world;
  giveUpSeat(life, blob);
  moveToCellCentre(world, blob, errands.homeCell[blob]);
  errands.phase[blob] = PHASE_ASLEEP;
  errands.activity[blob] = ACTIVITY_STAY;
}
