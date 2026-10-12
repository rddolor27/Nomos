import { FACING_UP } from '../agents/actions.ts';
import { drawBelow3 } from '../random/draw.ts';
import { LIFE_DRAW } from '../random/streams.ts';
import { tileOf } from '../world/ground.ts';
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
import { clearRuns, halt, pathTicks, runCount, snapToTile, startRun } from '../street/motion.ts';
import { RUN_BYTES } from '../street/runs.ts';
import { goIndoors, lifeEndTick } from './activities.ts';
import { NO_FRIEND, meet } from './friends.ts';
import { reliefOf, relieveNeed, settleNeeds } from './needs.ts';
import { FRIENDS, NEED_COMPANY, NEED_FUN, type Life } from './store.ts';
import { FRIEND_STRENGTH, MODE_VISIT, VISIT_STRENGTH } from './table.ts';

// Visits (M3.2 Ruling 4, Task 7): a blob walks to a friend's home, the leg planned from where it stands to the friend's door tile
// (street/legs.ts), and finds the friend at home or not. At home, the friend is a host: the visitor goes in and spends a keyed 60 to
// 120 ticks indoors, both blobs ease and the friendship grows, and then the visitor walks home. Not at home, the visitor stands at the
// door for a moment under the question bubble and turns back. Like every choice a visit ends, with its way home, by LIFE_END_MINUTE,
// and a visitor never stops for a chat, as a blob going to work never does.
export const MIN_VISIT_TICKS = 60;
export const MAX_VISIT_TICKS = 120;
const VISIT_SPAN = MAX_VISIT_TICKS - MIN_VISIT_TICKS + 1;
// How long a visitor stands at the door of an empty house.
export const CALL_TICKS = 12;
// The purposes of the draws on LIFE_DRAW, after the chat's length, 6, and the seat, 7 (life/activities.ts): the friend and the visit.
const DRAW_FRIEND = 8;
const DRAW_VISIT = 9;

// Scratch for one pick: each slot's weight, written before it is read.
const weights = new Int32Array(FRIENDS);

// Whether the host is at home for a guest: indoors and free, or out on its own doorstep and not in a chat.
function isAtHome(errands: Errands, life: Life, host: number, tick: number): boolean {
  const phase = errands.phase[host];
  const activity = errands.activity[host];
  if (phase === PHASE_ASLEEP) return activity === ACTIVITY_STAY;
  return phase === PHASE_STAYING && activity === ACTIVITY_DOORSTEP && tick >= life.chatUntil[host];
}

// A slot's weight for the pick: its strength if it is a friend who is at home now, else 0.
function weightOf(world: World, blob: number, slot: number, tick: number): number {
  const { errands, life } = world;
  const strength = life.friendStrength[blob * FRIENDS + slot];
  if (strength < FRIEND_STRENGTH) return 0;
  return isAtHome(errands, life, life.friendId[blob * FRIENDS + slot] - 1, tick) ? strength : 0;
}

// The friend to visit: a keyed draw in proportion to strength among the blob's friends who are at home, which a blob knows as one
// who sees a friend's door is open when it sets off, or NO_FRIEND when none is. Such a friend may still be gone when it arrives.
export function pickVisitee(world: World, blob: number, tick: number): number {
  let total = 0;
  for (let slot = 0; slot < FRIENDS; slot++) {
    weights[slot] = weightOf(world, blob, slot, tick);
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

// Sets the blob off to its friend's home, and returns whether it can: a leg that is cut off, too winding for 32 runs or already
// there is none, and one that cannot be walked out, stayed in for the least visit and walked home before LIFE_END_MINUTE does not
// fit. The runs stay in its row for the walk home, backward.
export function startVisit(world: World, blob: number, tick: number, friend: number, sites: number): boolean {
  const { agents, errands, fields, ground, life } = world;
  const base = blob * RUN_BYTES;
  const from = tileOf(agents.y[blob]) * ground.width + tileOf(agents.x[blob]);
  const door = errands.homeCell[friend];
  const count = planLeg(fields, ground.width, ground.height, errands.siteX, errands.siteY, sites, from, door, NO_HUB, errands.runs, base);
  if (count <= 0) return false;
  if (1 + 2 * pathTicks(errands.runs, base, count) + MIN_VISIT_TICKS > lifeEndTick(tick) - tick) {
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

// A keyed 60 to 120 ticks, or what lets the visitor walk home by LIFE_END_MINUTE, which a chat on the way may have cut short.
function visitTicks(world: World, blob: number, tick: number, left: number): number {
  const wanted = MIN_VISIT_TICKS + drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_VISIT, VISIT_SPAN);
  return Math.max(1, Math.min(wanted, left));
}

// The host's side of a visit that starts now, written in the visitor's tick: its needs settle, its fun and company are eased by what the
// visitor's will be over the visit, it goes in if it sits on its doorstep, and it stays in until the visit is over.
function receiveGuest(world: World, host: number, tick: number, length: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, host, tick);
  relieveNeed(life, host, NEED_FUN, length * reliefOf(MODE_VISIT, NEED_FUN));
  relieveNeed(life, host, NEED_COMPANY, length * reliefOf(MODE_VISIT, NEED_COMPANY));
  if (errands.phase[host] === PHASE_STAYING) goIndoors(world, host);
  errands.endTick[host] = Math.max(errands.endTick[host], tick + length);
}

// The visitor has walked its leg out and stands at the friend's door. Its needs settle first, while it is still on its way.
export function startVisiting(world: World, blob: number, tick: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, blob, tick);
  halt(world, blob, FACING_UP);
  const host = life.host[blob] - 1;
  const base = blob * RUN_BYTES;
  const left = lifeEndTick(tick) - tick - pathTicks(errands.runs, base, runCount(errands.runs, base));
  if (isAtHome(errands, life, host, tick)) {
    const length = visitTicks(world, blob, tick, left);
    errands.phase[blob] = PHASE_ASLEEP;
    errands.endTick[blob] = tick + length;
    receiveGuest(world, host, tick, length);
    meet(life, blob, host, VISIT_STRENGTH);
  } else {
    errands.phase[blob] = PHASE_STAYING;
    errands.endTick[blob] = tick + Math.max(1, Math.min(CALL_TICKS, left));
  }
}

// The visit is over, or nobody was home: the visitor walks home along its leg, backward, from the friend's door.
export function endVisit(world: World, blob: number, tick: number): void {
  const { errands, life } = world;
  settleNeeds(life, errands, blob, tick);
  life.host[blob] = 0;
  snapToTile(world, blob);
  startRun(world, blob, tick, runCount(errands.runs, blob * RUN_BYTES) - 1, true);
  errands.phase[blob] = PHASE_COMING;
}
