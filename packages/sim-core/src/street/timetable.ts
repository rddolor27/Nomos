import { FACING_DOWN, FACING_UP } from '../agents/actions.ts';
import { isFood } from '../goods/goods.ts';
import { endStay, parkFree, startStaying } from '../life/activities.ts';
import { fadeFriends } from '../life/friends.ts';
import { recordMealEaten, settleNeeds } from '../life/needs.ts';
import { endVisit, startVisiting } from '../life/visits.ts';
import { drawBelow3 } from '../random/draw.ts';
import { STREET_DRAW } from '../random/streams.ts';
import { TICKS_PER_DAY, getDay, isRestDay } from '../time/calendar.ts';
import { toTile } from '../world/ground.ts';
import { TICK, type World } from '../world/world.ts';
import {
  ACTIVITY_EAT,
  ACTIVITY_FETCH,
  ACTIVITY_SLEEP,
  ACTIVITY_VISIT,
  ACTIVITY_WORK,
  PHASE_ASLEEP,
  PHASE_BUYING,
  PHASE_COMING,
  PHASE_EATING,
  PHASE_GOING,
  PHASE_KEEPING,
  PHASE_LEAVING,
  PHASE_STAYING,
  PHASE_WORKING,
  PURPOSE_FOOD,
  PURPOSE_GOODS,
  type Errands,
} from './errands.ts';
import { clearRuns, halt, countPathTicks, placeAtCentre, placeAtSpot, countRowRuns, snapToTile, startRun } from './motion.ts';
import { findPathRuns, RUN_BYTES } from './runs.ts';

// Minutes are ticks into the day (M2.7 Ruling 3). Work from 06:00 to 15:00, then shopping for what was bought. Measured at
// Highcourt, a way averages 259 ticks and runs to 632. A trip starts only if it is home by 22:00, so streets are empty until
// 06:00. A blob with time left after its trips is free until 21:30 (M3.2 Ruling 5, life/choose.ts). Every time is a keyed
// draw on STREET_DRAW, so no rule reads a look, culture or wallet.
export const OPENING_MINUTE = 360;
export const NIGHT_MINUTE = 1_320;
const WAKE_MINUTE = 240;
const WAKE_SPREAD = 120;
const WORK_OUT_SPREAD = 60;
const WORK_IN_MINUTE = 900;
const WORK_IN_SPREAD = 60;
const FOOD_SPREAD = 240;
const GOODS_SPREAD = 240;
const COMMUTE_MAX_TICKS = 300;
export const BUY_TICKS = 10;
export const EAT_TICKS = 24;

// STREET_DRAW purposes, keyed (blob, day, purpose); a spot at a shop adds the trip's purpose.
const DRAW_WAKE = 0;
const DRAW_WORK_OUT = 1;
const DRAW_WORK_IN = 2;
const DRAW_FOOD_OUT = 3;
const DRAW_GOODS_OUT = 4;
const DRAW_SHOP_SPOT = 5;
const DRAW_HOME_SPOT = 8;

// By trip purpose.
const STAY_TICKS = Int32Array.of(0, BUY_TICKS + EAT_TICKS, BUY_TICKS);
const START_SPREAD = Int32Array.of(WORK_OUT_SPREAD, FOOD_SPREAD, GOODS_SPREAD);
const START_DRAW = Uint8Array.of(DRAW_WORK_OUT, DRAW_FOOD_OUT, DRAW_GOODS_OUT);
export const NO_START = -1;

function drawMinute(world: World, i: number, day: number, purpose: number, spread: number): number {
  return drawBelow3(world.seed, STREET_DRAW, i, day, purpose, spread);
}

// placeAtSpot reads only the low 24 bits, so reducing here keeps them and avoids a heap number in a tick (random/draw.ts).
const SPOT_VALUES = 1 << 24;

function drawSpot(world: World, i: number, day: number, purpose: number): number {
  return drawBelow3(world.seed, STREET_DRAW, i, day, purpose, SPOT_VALUES);
}

export function sleepUntil(world: World, i: number, day: number): void {
  const errands = world.errands;
  settleNeeds(world.life, errands, i, world.globals[TICK]);
  errands.phase[i] = PHASE_ASLEEP;
  errands.activity[i] = ACTIVITY_SLEEP;
  errands.good[i] = 0;
  errands.endTick[i] = day * TICKS_PER_DAY + WAKE_MINUTE + drawMinute(world, i, day, DRAW_WAKE, WAKE_SPREAD);
  clearRuns(errands.runs, i);
}

// Ticks one way, or -1 if the home is cut off, the way needs over MAX_RUNS runs, or the premises is at the door.
function planPathTo(world: World, i: number, shop: number): number {
  const { ground, errands, fields, agents } = world;
  const from = toTile(agents.y[i]) * ground.width + toTile(agents.x[i]);
  const base = i * RUN_BYTES;
  const count = findPathRuns(fields, shop * ground.width * ground.height, ground.width, from, errands.runs, base);
  return count > 0 ? countPathTicks(errands.runs, base, count) : -1;
}

function setOffAt(world: World, i: number, activity: number, shop: number, tick: number): void {
  const errands = world.errands;
  settleNeeds(world.life, errands, i, world.globals[TICK]);
  errands.phase[i] = PHASE_LEAVING;
  errands.activity[i] = activity;
  errands.shop[i] = shop;
  errands.endTick[i] = tick;
}

function planWork(world: World, i: number, day: number): boolean {
  const errands = world.errands;
  const firm = world.agents.employer[i];
  if (isRestDay(day) || firm < 0) return false;
  const shop = errands.firmShop[firm] - 1;
  if (shop < 0) return false;
  const ticks = planPathTo(world, i, shop);
  if (ticks < 0 || ticks > COMMUTE_MAX_TICKS) {
    clearRuns(errands.runs, i);
    return false;
  }
  const out = day * TICKS_PER_DAY + OPENING_MINUTE + drawMinute(world, i, day, DRAW_WORK_OUT, WORK_OUT_SPREAD);
  errands.good[i] = 0;
  setOffAt(world, i, ACTIVITY_WORK, shop, out);
  return true;
}

// A keyed start over the trip's spread, or over what is left when less: clamping to the last moment would pile long trips on
// one tick. Never `tick` itself, since walkStreets has passed this blob, so the start would run a tick late.
export function drawStartTick(world: World, i: number, tick: number, purpose: number, ticks: number): number {
  const day = getDay(tick);
  const earliest = Math.max(tick + 1, day * TICKS_PER_DAY + OPENING_MINUTE);
  const latest = day * TICKS_PER_DAY + NIGHT_MINUTE - STAY_TICKS[purpose] - 2 * ticks;
  if (latest < earliest) return NO_START;
  return earliest + drawMinute(world, i, day, START_DRAW[purpose], Math.min(START_SPREAD[purpose], latest - earliest + 1));
}

function planShopping(world: World, i: number, tick: number, purpose: number): boolean {
  const errands = world.errands;
  const bought = purpose === PURPOSE_FOOD ? errands.dayFood[i] : errands.dayGoods[i];
  const shop = bought === 0 ? -1 : errands.firmShop[bought - 1] - 1;
  if (shop < 0) return false;
  const ticks = planPathTo(world, i, shop);
  const start = ticks < 0 ? NO_START : drawStartTick(world, i, tick, purpose, ticks);
  if (start === NO_START) {
    clearRuns(errands.runs, i);
    return false;
  }
  errands.good[i] = world.goods.good[bought - 1];
  setOffAt(world, i, ACTIVITY_FETCH, shop, start);
  return true;
}

// The one wake a blob has a day, so it is where its friends fade (Ruling 4).
function planDay(world: World, i: number, tick: number): void {
  const day = getDay(tick);
  fadeFriends(world.life, i);
  if (planWork(world, i, day) || planShopping(world, i, tick, PURPOSE_FOOD) || planShopping(world, i, tick, PURPOSE_GOODS)) return;
  parkFree(world, i, tick);
}

function continueAfterWork(world: World, i: number, tick: number): void {
  if (!planShopping(world, i, tick, PURPOSE_FOOD)) parkFree(world, i, tick);
}

// A rest day has a second trip, for goods.
function continueAfterFood(world: World, i: number, tick: number): void {
  if (!isRestDay(getDay(tick)) || !planShopping(world, i, tick, PURPOSE_GOODS)) parkFree(world, i, tick);
}

function depart(world: World, i: number, tick: number): void {
  snapToTile(world, i);
  startRun(world, i, tick, 0, false);
  world.errands.phase[i] = PHASE_GOING;
}

// A stall keeps a keeper's name after it leaves.
function isCounterFree(errands: Errands, shop: number): boolean {
  const keeper = errands.keeper[shop] - 1;
  return keeper < 0 || errands.phase[keeper] !== PHASE_KEEPING || errands.shop[keeper] !== shop;
}

// Only a stall's first arrival stands behind the counter (Ruling 7); others go indoors.
function startWork(world: World, i: number, tick: number): void {
  const errands = world.errands;
  const shop = errands.shop[i];
  const day = getDay(tick);
  errands.endTick[i] = Math.max(tick + 1, day * TICKS_PER_DAY + WORK_IN_MINUTE + drawMinute(world, i, day, DRAW_WORK_IN, WORK_IN_SPREAD));
  errands.phase[i] = PHASE_WORKING;
  halt(world, i, FACING_DOWN);
  if (errands.shopStall[shop] === 0 || !isCounterFree(errands, shop)) return;
  errands.keeper[shop] = i + 1;
  errands.phase[i] = PHASE_KEEPING;
  placeAtCentre(world, i, errands.siteX[shop], errands.siteY[shop] - 1);
}

function startBuying(world: World, i: number, tick: number): void {
  const errands = world.errands;
  const shop = errands.shop[i];
  const purpose = isFood(errands.good[i]) ? PURPOSE_FOOD : PURPOSE_GOODS;
  placeAtSpot(world, i, errands.siteX[shop], errands.siteY[shop], drawSpot(world, i, getDay(tick), DRAW_SHOP_SPOT + purpose));
  halt(world, i, FACING_UP);
  errands.phase[i] = PHASE_BUYING;
  errands.endTick[i] = tick + BUY_TICKS;
}

function startHome(world: World, i: number, tick: number): void {
  const errands = world.errands;
  const shop = errands.shop[i];
  placeAtCentre(world, i, errands.siteX[shop], errands.siteY[shop]);
  startRun(world, i, tick, countRowRuns(errands.runs, i * RUN_BYTES) - 1, true);
  errands.phase[i] = PHASE_COMING;
}

function startEating(world: World, i: number, tick: number): void {
  const { agents, errands } = world;
  recordMealEaten(world.life, errands, i, tick);
  placeAtSpot(world, i, toTile(agents.x[i]), toTile(agents.y[i]), drawSpot(world, i, getDay(tick), DRAW_HOME_SPOT));
  halt(world, i, FACING_DOWN);
  errands.phase[i] = PHASE_EATING;
  errands.activity[i] = ACTIVITY_EAT;
  errands.endTick[i] = tick + EAT_TICKS;
}

function arriveHome(world: World, i: number, tick: number): void {
  const errands = world.errands;
  halt(world, i, FACING_DOWN);
  if (errands.activity[i] === ACTIVITY_WORK) continueAfterWork(world, i, tick);
  else if (isFood(errands.good[i])) startEating(world, i, tick);
  else parkFree(world, i, tick);
}

export function arrive(world: World, i: number, tick: number): void {
  const errands = world.errands;
  const activity = errands.activity[i];
  if (errands.phase[i] === PHASE_COMING) arriveHome(world, i, tick);
  else if (activity === ACTIVITY_WORK) startWork(world, i, tick);
  else if (activity === ACTIVITY_FETCH) startBuying(world, i, tick);
  else if (activity === ACTIVITY_VISIT) startVisiting(world, i, tick);
  else startStaying(world, i, tick);
}

// A visitor's phase running out sends it home.
export function wake(world: World, i: number, tick: number): void {
  const errands = world.errands;
  const phase = errands.phase[i];
  const visiting = errands.activity[i] === ACTIVITY_VISIT;
  if (phase === PHASE_ASLEEP) {
    if (errands.activity[i] === ACTIVITY_SLEEP) planDay(world, i, tick);
    else if (visiting) endVisit(world, i, tick);
    else parkFree(world, i, tick);
  } else if (phase === PHASE_LEAVING) depart(world, i, tick);
  else if (phase === PHASE_STAYING) {
    if (visiting) endVisit(world, i, tick);
    else endStay(world, i, tick);
  } else if (phase <= PHASE_BUYING) startHome(world, i, tick);
  else {
    errands.good[i] = 0;
    continueAfterFood(world, i, tick);
  }
}
