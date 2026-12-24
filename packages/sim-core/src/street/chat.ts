import { FACING_DOWN, FACING_LEFT, FACING_RIGHT, FACING_UP } from '../agents/actions.ts';
import { meet } from '../life/friends.ts';
import { computeNeedLevel, relieveNeed, settleNeeds } from '../life/needs.ts';
import { CELL_HIDDEN, NEED_COMPANY, TALLY_CHECKED, TALLY_LOOKED, TALLY_PAIRED } from '../life/store.ts';
import { CHAT_RELIEF_PER_TICK, CHAT_STRENGTH, LOOK_BASE, LOOK_STEP } from '../life/table.ts';
import { drawBelow3 } from '../random/draw.ts';
import { LIFE_DRAW } from '../random/streams.ts';
import { TICKS_PER_DAY, getDay, getMinuteOfDay } from '../time/calendar.ts';
import { toTile, isWalkableAt } from '../world/ground.ts';
import { TICK, type World } from '../world/world.ts';
import { ACTIVITY_DOORSTEP, ACTIVITY_VISIT, PHASE_COMING, PHASE_STAYING, type Errands } from './errands.ts';
import { halt, countPathTicks, countRowRuns } from './motion.ts';
import { RUN_BYTES } from './runs.ts';
import { NIGHT_MINUTE, OPENING_MINUTE } from './timetable.ts';

// Chats (M3.2 Ruling 3), with R5's per-cell aggregate as perception: a 2 x 2 tile cell's mailbox holds the last blob that
// looked there and found no one. A quarter of the blobs may look each tick, and a look checks only that one waiter. A chat
// moves both end ticks on by its length. Runs after the life system.
export const MAX_NEIGHBOURS = 16;
export const CHAT_MIN_TICKS = 20;
export const CHAT_MAX_TICKS = 60;
// No chat starts from 21:00, half an hour before the life system's last choice ends.
export const CHAT_LAST_MINUTE = 1_260;

// 1.5 tiles.
const NEAR_Q8 = 6_144;
const NEAR_SQUARED = NEAR_Q8 * NEAR_Q8;
// Ticks a waiter stays in the mailbox after it last looked. Measured at Highcourt over day 0 of ten seeds: 131 plaza chats
// at 8 ticks, 160 at 32.
const WAIT_TICKS = 32;
const LOOK_EVERY = 4;
const LOOK_MASK = LOOK_EVERY - 1;
const CHAT_SPAN = CHAT_MAX_TICKS - CHAT_MIN_TICKS + 1;
// After activities.ts's purposes 0 to 3 and the opening moods' 4 and 5 on LIFE_DRAW.
const DRAW_CHAT = 6;

// Work, shopping and meals are not free time, and a visitor is bound for its friend's door as a worker is for its post.
function isFreeOut(errands: Errands, blob: number): boolean {
  const activity = errands.activity[blob];
  return errands.phase[blob] >= PHASE_STAYING && activity >= ACTIVITY_DOORSTEP && activity !== ACTIVITY_VISIT;
}

function isLonely(world: World, blob: number, tick: number): boolean {
  const { errands, life } = world;
  return computeNeedLevel(life, errands, blob, NEED_COMPANY, tick) + life.sociable[blob] * LOOK_STEP > LOOK_BASE;
}

function getMailCell(world: World, blob: number): number {
  const { agents, ground } = world;
  return (toTile(agents.y[blob]) >> 1) * ((ground.width + 1) >> 1) + (toTile(agents.x[blob]) >> 1);
}

// The bounds come first so that the squares stay inside int32.
function isNear(world: World, a: number, b: number): boolean {
  const { x, y } = world.agents;
  const dx = x[a] - x[b];
  const dy = y[a] - y[b];
  return Math.abs(dx) <= NEAR_Q8 && Math.abs(dy) <= NEAR_Q8 && dx * dx + dy * dy <= NEAR_SQUARED;
}

// A blob on its way out counts as staying a single tick, the least startStaying leaves it, so a delay costs its stay first.
function estimateHomeTick(errands: Errands, blob: number): number {
  const { runs } = errands;
  const base = blob * RUN_BYTES;
  const end = errands.endTick[blob];
  if (errands.activity[blob] === ACTIVITY_DOORSTEP) return end;
  const way = countPathTicks(runs, base, countRowRuns(runs, base));
  const phase = errands.phase[blob];
  if (phase === PHASE_STAYING) return end + way;
  if (phase === PHASE_COMING) return end + countPathTicks(runs, base, errands.run[blob]);
  return end + way - countPathTicks(runs, base, errands.run[blob] + 1) + 1 + way;
}

// Cut to what leaves both home by 22:00: every choice ends its way home by 21:30, and a chat may use the half hour left.
function drawChatLength(world: World, looker: number, waiter: number, tick: number): number {
  const { errands } = world;
  const wanted = CHAT_MIN_TICKS + drawBelow3(world.seed, LIFE_DRAW, looker, tick, DRAW_CHAT, CHAT_SPAN);
  const night = getDay(tick) * TICKS_PER_DAY + NIGHT_MINUTE;
  return Math.min(wanted, night - Math.max(estimateHomeTick(errands, looker), estimateHomeTick(errands, waiter)));
}

// Partners stand a tile apart so neither hides the other's face (M3.2 polish). Only a stander steps, within STRAY_TILES of
// its seat, and returns when its stay ends (life/activities.ts). A walker never moves, as a step off its way would leave it
// for good.
const TILE_Q8 = 4_096;
const NEIGHBOURS = 4;
const APART_X = Int32Array.of(-TILE_Q8, TILE_Q8, 0, 0);
const APART_Y = Int32Array.of(0, 0, -TILE_Q8, TILE_Q8);
const WALKERS_APART_Q8 = 2_048;
export const STRAY_TILES = 2;
const NO_MOVER = -1;

// A blob that holds no cell never strays.
function isTooFarFromSeat(world: World, blob: number, xQ8: number, yQ8: number): boolean {
  const seat = world.life.seat[blob] - 1;
  if (seat < 0) return false;
  const seatX = seat % world.ground.width;
  const seatY = (seat - seatX) / world.ground.width;
  return Math.abs(toTile(xQ8) - seatX) > STRAY_TILES || Math.abs(toTile(yQ8) - seatY) > STRAY_TILES;
}

function pickMover(errands: Errands, looker: number, waiter: number): number {
  if (errands.phase[looker] === PHASE_STAYING) return looker;
  return errands.phase[waiter] === PHASE_STAYING ? waiter : NO_MOVER;
}

// Steps to the standable side tile of the anchor that fewest others hold, then nearest; false when there is none.
function stepApart(world: World, mover: number, anchor: number): boolean {
  const { x, y } = world.agents;
  const { ground, life } = world;
  const own = life.seat[mover] - 1;
  let best = -1;
  let bestHeld = CELL_HIDDEN;
  let bestSquared = 0x7fffffff;
  for (let k = 0; k < NEIGHBOURS; k++) {
    const toX = x[anchor] + APART_X[k];
    const toY = y[anchor] + APART_Y[k];
    if (!isWalkableAt(ground, toX, toY) || isTooFarFromSeat(world, mover, toX, toY)) continue;
    const cell = toTile(toY) * ground.width + toTile(toX);
    if (life.holds[cell] === CELL_HIDDEN) continue;
    const held = life.holds[cell] - (cell === own ? 1 : 0);
    if (held > bestHeld) continue;
    const squared = (toX - x[mover]) * (toX - x[mover]) + (toY - y[mover]) * (toY - y[mover]);
    if (held < bestHeld || squared < bestSquared) {
      best = k;
      bestHeld = held;
      bestSquared = squared;
    }
  }
  if (best < 0) return false;
  x[mover] = x[anchor] + APART_X[best];
  y[mover] = y[anchor] + APART_Y[best];
  return true;
}

function isUnderAwning(world: World, blob: number): boolean {
  const { agents, ground, life } = world;
  return life.holds[toTile(agents.y[blob]) * ground.width + toTile(agents.x[blob])] === CELL_HIDDEN;
}

// Both are near, so the squares stay inside int32. A walker under an awning cannot step out, so it does not chat there.
function tryStandApart(world: World, looker: number, waiter: number): boolean {
  const mover = pickMover(world.errands, looker, waiter);
  const anchor = mover === looker ? waiter : looker;
  if (mover !== NO_MOVER) return !isUnderAwning(world, anchor) && stepApart(world, mover, anchor);
  const { x, y } = world.agents;
  const dx = x[looker] - x[waiter];
  const dy = y[looker] - y[waiter];
  return dx * dx + dy * dy >= WALKERS_APART_Q8 * WALKERS_APART_Q8 && !isUnderAwning(world, looker) && !isUnderAwning(world, waiter);
}

function findFacingTowards(world: World, from: number, to: number): number {
  const { x, y } = world.agents;
  const dx = x[to] - x[from];
  const dy = y[to] - y[from];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? FACING_RIGHT : FACING_LEFT;
  return dy < 0 ? FACING_UP : FACING_DOWN;
}

// Needs settle first, since the chat's company eases in one lump (Ruling 1).
function pauseForChat(world: World, blob: number, other: number, tick: number, length: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, blob, tick);
  relieveNeed(life, blob, NEED_COMPANY, length * CHAT_RELIEF_PER_TICK);
  life.chatUntil[blob] = tick + length;
  life.chatWith[blob] = other + 1;
  errands.endTick[blob] += length;
  halt(world, blob, findFacingTowards(world, blob, other));
}

// Blobs of one household are family, not friends, so they don't remember each other (M3.2 Ruling 4).
function tryChat(world: World, looker: number, waiter: number, tick: number): boolean {
  const { errands, life } = world;
  if (!isFreeOut(errands, waiter) || tick < life.chatUntil[waiter] || !isNear(world, looker, waiter)) return false;
  const length = drawChatLength(world, looker, waiter, tick);
  if (length < CHAT_MIN_TICKS || !tryStandApart(world, looker, waiter)) return false;
  pauseForChat(world, looker, waiter, tick, length);
  pauseForChat(world, waiter, looker, tick, length);
  if (errands.homeCell[looker] !== errands.homeCell[waiter]) meet(life, looker, waiter, CHAT_STRENGTH);
  life.tally[TALLY_PAIRED]++;
  return true;
}

function seekChat(world: World, looker: number, tick: number): void {
  const { life } = world;
  const cell = getMailCell(world, looker);
  const waiter = life.mailBlob[cell] - 1;
  if (waiter >= 0 && waiter !== looker && tick - life.mailTick[cell] < WAIT_TICKS) {
    life.tally[TALLY_CHECKED] = 1;
    if (tryChat(world, looker, waiter, tick)) {
      life.mailBlob[cell] = 0;
      return;
    }
  }
  life.mailBlob[cell] = looker + 1;
  life.mailTick[cell] = tick;
}

// Writes only the two blobs' rows, their needs, the mailbox and the tally, never money.
export function pairChats(world: World): void {
  const tick = world.globals[TICK];
  const { agents, errands, life } = world;
  life.tally.fill(0);
  const minute = getMinuteOfDay(tick);
  if (minute < OPENING_MINUTE || minute >= CHAT_LAST_MINUTE) return;
  const count = agents.count[0];
  for (let i = -tick & LOOK_MASK; i < count; i += LOOK_EVERY) {
    if (!isFreeOut(errands, i) || tick < life.chatUntil[i] || !isLonely(world, i, tick)) continue;
    life.tally[TALLY_LOOKED]++;
    seekChat(world, i, tick);
  }
}
