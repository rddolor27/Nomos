import { FACING_UP } from '../agents/actions.ts';
import { drawBelow3 } from '../random/draw.ts';
import { LIFE_DRAW } from '../random/streams.ts';
import { toTile } from '../world/ground.ts';
import type { World } from '../world/world.ts';
import {
  ACTIVITY_DOORSTEP,
  ACTIVITY_STAY,
  ACTIVITY_VISIT,
  PHASE_ASLEEP,
  PHASE_COMING,
  PHASE_LEAVING,
  PHASE_STAYING,
  type Errands,
} from '../street/errands.ts';
import { NO_HUB, planLeg } from '../street/legs.ts';
import { clearRuns, halt, countPathTicks, countRowRuns, snapToTile, startRun } from '../street/motion.ts';
import { RUN_BYTES } from '../street/runs.ts';
import { goIndoors, computeLifeEndTick } from './activities.ts';
import { NO_FRIEND, meet } from './friends.ts';
import { getRelief, relieveNeed, settleNeeds } from './needs.ts';
import { FRIENDS, NEED_COMPANY, NEED_FUN, type Life } from './store.ts';
import { FRIEND_STRENGTH, MODE_VISIT, VISIT_STRENGTH } from './table.ts';

// M3.2 Ruling 4: a blob walks to a friend's door. A friend at home hosts it indoors and both ease; else it waits under
// the question bubble and returns. The visit ends by LIFE_END_MINUTE, way home included, and a visitor never chats.
export const MIN_VISIT_TICKS = 60;
export const MAX_VISIT_TICKS = 120;
const VISIT_SPAN = MAX_VISIT_TICKS - MIN_VISIT_TICKS + 1;
// How long a visitor stands at an empty house.
export const CALL_TICKS = 12;
// LIFE_DRAW purposes, after 6 (chat length) and 7 (seat).
const DRAW_FRIEND = 8;
const DRAW_VISIT = 9;

// Scratch for one pick.
const weights = new Int32Array(FRIENDS);

// Indoors and free, or on its doorstep and not chatting.
function isAtHome(errands: Errands, life: Life, host: number, tick: number): boolean {
  const phase = errands.phase[host];
  const activity = errands.activity[host];
  if (phase === PHASE_ASLEEP) return activity === ACTIVITY_STAY;
  return phase === PHASE_STAYING && activity === ACTIVITY_DOORSTEP && tick >= life.chatUntil[host];
}

// Strength if a friend at home now, else 0.
function computeVisitWeight(world: World, blob: number, slot: number, tick: number): number {
  const { errands, life } = world;
  const strength = life.friendStrength[blob * FRIENDS + slot];
  if (strength < FRIEND_STRENGTH) return 0;
  return isAtHome(errands, life, life.friendId[blob * FRIENDS + slot] - 1, tick) ? strength : 0;
}

// Weighted by strength over friends at home now; one may be gone on arrival.
export function pickVisitee(world: World, blob: number, tick: number): number {
  let total = 0;
  for (let slot = 0; slot < FRIENDS; slot++) {
    weights[slot] = computeVisitWeight(world, blob, slot, tick);
    total += weights[slot];
  }
  if (total === 0) return NO_FRIEND;
  let draw = drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_FRIEND, total);
  for (let slot = 0; slot < FRIENDS; slot++) {
    if (draw < weights[slot]) return world.life.friendId[blob * FRIENDS + slot] - 1;
    draw -= weights[slot];
  }
  return NO_FRIEND;
}

// Returns false when there is no leg or no time to walk out, visit and return; the runs stay for the walk home.
export function startVisit(world: World, blob: number, tick: number, friend: number, sites: number): boolean {
  const { agents, errands, fields, ground, life } = world;
  const base = blob * RUN_BYTES;
  const from = toTile(agents.y[blob]) * ground.width + toTile(agents.x[blob]);
  const door = errands.homeCell[friend];
  const count = planLeg(fields, ground.width, ground.height, errands.siteX, errands.siteY, sites, from, door, NO_HUB, errands.runs, base);
  if (count <= 0) return false;
  if (1 + 2 * countPathTicks(errands.runs, base, count) + MIN_VISIT_TICKS > computeLifeEndTick(tick) - tick) {
    clearRuns(errands.runs, blob);
    return false;
  }
  life.host[blob] = friend + 1;
  errands.phase[blob] = PHASE_LEAVING;
  errands.activity[blob] = ACTIVITY_VISIT;
  errands.good[blob] = 0;
  errands.endTick[blob] = tick + 1;
  return true;
}

// Cut to what gets the visitor home by LIFE_END_MINUTE.
function drawVisitTicks(world: World, blob: number, tick: number, left: number): number {
  const wanted = MIN_VISIT_TICKS + drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_VISIT, VISIT_SPAN);
  return Math.max(1, Math.min(wanted, left));
}

// The host's side, written in the visitor's tick.
function receiveGuest(world: World, host: number, tick: number, length: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, host, tick);
  relieveNeed(life, host, NEED_FUN, length * getRelief(MODE_VISIT, NEED_FUN));
  relieveNeed(life, host, NEED_COMPANY, length * getRelief(MODE_VISIT, NEED_COMPANY));
  if (errands.phase[host] === PHASE_STAYING) goIndoors(world, host);
  errands.endTick[host] = Math.max(errands.endTick[host], tick + length);
}

// Needs settle while still on the way.
export function startVisiting(world: World, blob: number, tick: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, blob, tick);
  halt(world, blob, FACING_UP);
  const host = life.host[blob] - 1;
  const base = blob * RUN_BYTES;
  const left = computeLifeEndTick(tick) - tick - countPathTicks(errands.runs, base, countRowRuns(errands.runs, base));
  if (isAtHome(errands, life, host, tick)) {
    const length = drawVisitTicks(world, blob, tick, left);
    errands.phase[blob] = PHASE_ASLEEP;
    errands.endTick[blob] = tick + length;
    receiveGuest(world, host, tick, length);
    meet(life, blob, host, VISIT_STRENGTH);
  } else {
    errands.phase[blob] = PHASE_STAYING;
    errands.endTick[blob] = tick + Math.max(1, Math.min(CALL_TICKS, left));
  }
}

// Also when nobody was home.
export function endVisit(world: World, blob: number, tick: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, blob, tick);
  life.host[blob] = 0;
  snapToTile(world, blob);
  startRun(world, blob, tick, countRowRuns(errands.runs, blob * RUN_BYTES) - 1, true);
  errands.phase[blob] = PHASE_COMING;
}
