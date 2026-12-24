import { drawBelow3 } from '../random/draw.ts';
import { LIFE_DRAW } from '../random/streams.ts';
import { TICKS_PER_DAY, getDay } from '../time/calendar.ts';
import { toTile } from '../world/ground.ts';
import { TICK, type World } from '../world/world.ts';
import { ACTIVITY_GREEN, ACTIVITY_PLAZA, countSites } from '../street/errands.ts';
import { UNREACHED } from '../street/fields.ts';
import { countRunTicks } from '../street/motion.ts';
import { SITE_GREEN, SITE_PLAZA } from '../street/shops.ts';
import { OPENING_MINUTE, sleepUntil } from '../street/timetable.ts';
import {
  DRAW_PICK,
  MIN_STAY_TICKS,
  computeLifeEndTick,
  sitOnDoorstep,
  startOuting,
  stayIn,
} from './activities.ts';
import { NO_FRIEND } from './friends.ts';
import { getRelief } from './needs.ts';
import { NEEDS, REASON_NONE, type Life } from './store.ts';
import {
  COL_BASE,
  COL_CROWD_BASE,
  COL_CROWD_STEP,
  COL_FLOOR,
  COL_HOMEBODY,
  COL_RESTLESS,
  COL_SLOPE,
  COL_SOCIABLE,
  CROWD_CAP,
  DRIVE_SHIFT,
  MIN_ATTITUDE,
  MODE_DOORSTEP,
  MODE_FAMILY,
  MODE_GREEN,
  MODE_HOME,
  MODE_PLAZA,
  MODE_VISIT,
  OPTION_COLS,
  OPTION_WEIGHTS,
} from './table.ts';
import { TRAIT_MEAN } from './traits.ts';
import { MIN_VISIT_TICKS, pickVisitee, startVisit } from './visits.ts';

// M3.2 Ruling 2: chooses for the blobs walkStreets found free, in blob order.
// Options are table.ts's rows: staying in, doorstep, plaza, nearest green, and a visit to a friend at home. A score is
// a Q16 product of four ramps, any zero a veto: drive (relief times urgency, the level squared), attitude (liking moved
// by traits), way (walk length, 0 if it cannot end by LIFE_END) and crowd. The pick is a keyed weighted draw among the
// best three. All integer.
const OPTIONS = 5;
const OPTION_STAY = 0;
const OPTION_DOORSTEP = 1;
const OPTION_PLAZA = 2;
const OPTION_GREEN = 3;
const OPTION_VISIT = 4;
const TOP = 3;
const MAX_Q16 = 65_535;
// An option's target: a site, or the friend's row. An outing or visit with no target is vetoed.
const NO_OPTION_SITE = -1;
// decide turns staying in into the family's mode for a blob with housemates.
const OPTION_MODE = Uint8Array.of(MODE_HOME, MODE_DOORSTEP, MODE_PLAZA, MODE_GREEN, MODE_VISIT);

// 4 ticks a tile along the longer axis is the fewest a walk can take, since a diagonal tile takes 5.66.
const TILE_TICKS = countRunTicks(0, 1);

// Scratch for one choice.
const score = new Int32Array(OPTIONS);
const siteByOption = new Int32Array(OPTIONS).fill(NO_OPTION_SITE);
const wayByOption = new Int32Array(OPTIONS);
const leastWayByOption = new Int32Array(OPTIONS);
const optionMode = Uint8Array.from(OPTION_MODE);
const urgency = new Int32Array(NEEDS);
const bestOption = new Int32Array(TOP);
const bestScore = new Int32Array(TOP);

// b halves first, so the product stays within int32.
function mulQ16(a: number, b: number): number {
  return (a * (b >> 1)) >> 15;
}

function fillUrgencies(life: Life, blob: number): void {
  for (let need = 0; need < NEEDS; need++) {
    const level = life.needs[blob * NEEDS + need];
    urgency[need] = mulQ16(level, level);
  }
}

function computeDrive(option: number, row: number): number {
  let relief = 0;
  for (let need = 0; need < NEEDS; need++) relief += getRelief(optionMode[option], need) * urgency[need];
  return Math.min(MAX_Q16, OPTION_WEIGHTS[row + COL_FLOOR] + (relief >> DRIVE_SHIFT));
}

// imul, since * can give -0, which is not an int32 and costs a heap number in unoptimized code.
function computeAttitude(life: Life, blob: number, row: number): number {
  const lean =
    Math.imul(OPTION_WEIGHTS[row + COL_SOCIABLE], life.sociable[blob] - TRAIT_MEAN) +
    Math.imul(OPTION_WEIGHTS[row + COL_HOMEBODY], life.homebody[blob] - TRAIT_MEAN) +
    Math.imul(OPTION_WEIGHTS[row + COL_RESTLESS], life.restless[blob] - TRAIT_MEAN);
  return Math.min(MAX_Q16, Math.max(MIN_ATTITUDE, OPTION_WEIGHTS[row + COL_BASE] + (lean >> 7)));
}

function computeCrowdWeight(life: Life, option: number, row: number): number {
  const site = siteByOption[option];
  if (site === NO_OPTION_SITE || option === OPTION_VISIT) return MAX_Q16;
  return Math.min(MAX_Q16, OPTION_WEIGHTS[row + COL_CROWD_BASE] + Math.min(life.crowd[site], CROWD_CAP) * OPTION_WEIGHTS[row + COL_CROWD_STEP]);
}

function getLeastStay(option: number): number {
  return option === OPTION_VISIT ? MIN_VISIT_TICKS : MIN_STAY_TICKS;
}

// 0 when there is no target or no time; the least way is the Chebyshev distance in ticks.
function computeWayLeft(option: number, row: number, left: number): number {
  const site = siteByOption[option];
  if (site === NO_OPTION_SITE) return option >= OPTION_PLAZA ? 0 : MAX_Q16;
  if (1 + 2 * leastWayByOption[option] + getLeastStay(option) > left) return 0;
  return Math.max(0, MAX_Q16 - wayByOption[option] * OPTION_WEIGHTS[row + COL_SLOPE]);
}

function scoreOption(life: Life, blob: number, option: number, left: number): number {
  const row = option * OPTION_COLS;
  const way = computeWayLeft(option, row, left);
  if (way === 0) return 0;
  const liked = mulQ16(computeDrive(option, row), computeAttitude(life, blob, row));
  return mulQ16(mulQ16(liked, way), computeCrowdWeight(life, option, row));
}

// Records the nearest reachable site of a kind and the way to it.
function considerSite(world: World, site: number, option: number, fromX: number, fromY: number): void {
  const { errands, ground } = world;
  const dx = Math.abs(errands.siteX[site] - fromX);
  const dy = Math.abs(errands.siteY[site] - fromY);
  const way = TILE_TICKS * (dx + dy);
  const reached = world.fields[site * ground.width * ground.height + fromY * ground.width + fromX] !== UNREACHED;
  if (!reached || (siteByOption[option] !== NO_OPTION_SITE && way >= wayByOption[option])) return;
  siteByOption[option] = site;
  wayByOption[option] = way;
  leastWayByOption[option] = TILE_TICKS * Math.max(dx, dy);
}

function findSites(world: World, sites: number, fromX: number, fromY: number): void {
  const kind = world.errands.siteKind;
  siteByOption[OPTION_PLAZA] = NO_OPTION_SITE;
  siteByOption[OPTION_GREEN] = NO_OPTION_SITE;
  for (let site = 0; site < sites; site++) {
    if (kind[site] === SITE_PLAZA) considerSite(world, site, OPTION_PLAZA, fromX, fromY);
    else if (kind[site] === SITE_GREEN) considerSite(world, site, OPTION_GREEN, fromX, fromY);
  }
}

// No friend at home vetoes the visit; startVisit checks that a leg exists.
function findFriend(world: World, blob: number, tick: number, fromX: number, fromY: number): void {
  siteByOption[OPTION_VISIT] = NO_OPTION_SITE;
  const friend = pickVisitee(world, blob, tick);
  if (friend === NO_FRIEND) return;
  const door = world.errands.homeCell[friend];
  const doorX = door % world.ground.width;
  const dx = Math.abs(doorX - fromX);
  const dy = Math.abs((door - doorX) / world.ground.width - fromY);
  siteByOption[OPTION_VISIT] = friend;
  wayByOption[OPTION_VISIT] = TILE_TICKS * (dx + dy);
  leastWayByOption[OPTION_VISIT] = TILE_TICKS * Math.max(dx, dy);
}

// The lower option wins a tie, so a pick depends on scores alone.
function rankOptions(): void {
  bestScore.fill(0);
  for (let option = 0; option < OPTIONS; option++) {
    let at = TOP;
    while (at > 0 && score[option] > bestScore[at - 1]) at--;
    if (at === TOP) continue;
    for (let move = TOP - 1; move > at; move--) {
      bestScore[move] = bestScore[move - 1];
      bestOption[move] = bestOption[move - 1];
    }
    bestScore[at] = score[option];
    bestOption[at] = option;
  }
}

// Staying in's floor keeps the sum above 0.
function pickOption(world: World, blob: number, tick: number): number {
  let total = 0;
  for (let rank = 0; rank < TOP; rank++) total += bestScore[rank];
  let draw = drawBelow3(world.seed, LIFE_DRAW, blob, tick, DRAW_PICK, total);
  for (let rank = 0; rank < TOP - 1; rank++) {
    if (draw < bestScore[rank]) return bestOption[rank];
    draw -= bestScore[rank];
  }
  return bestOption[TOP - 1];
}

// The need + 1 that weighs most in the drive, or REASON_NONE.
function pickReason(option: number): number {
  let reason = REASON_NONE;
  let most = 0;
  for (let need = 0; need < NEEDS; need++) {
    const weight = getRelief(optionMode[option], need) * urgency[need];
    if (weight > most) {
      most = weight;
      reason = need + 1;
    }
  }
  return reason;
}

// An outing or visit with no way passes the turn: the blob stays in.
function setOffFor(world: World, blob: number, tick: number, option: number, sites: number): boolean {
  if (option === OPTION_PLAZA) return startOuting(world, blob, tick, siteByOption[option], ACTIVITY_PLAZA, sites);
  if (option === OPTION_GREEN) return startOuting(world, blob, tick, siteByOption[option], ACTIVITY_GREEN, sites);
  if (option === OPTION_VISIT) return startVisit(world, blob, tick, siteByOption[option], sites);
  return false;
}

function takeOption(world: World, blob: number, tick: number, option: number, sites: number, left: number): void {
  world.life.reason[blob] = pickReason(option);
  if (option === OPTION_DOORSTEP) sitOnDoorstep(world, blob, tick, left);
  else if (!setOffFor(world, blob, tick, option, sites)) stayIn(world, blob, tick, left);
}

function decide(world: World, blob: number, tick: number): void {
  const left = computeLifeEndTick(tick) - tick;
  if (left < MIN_STAY_TICKS) {
    sleepUntil(world, blob, getDay(tick) + 1);
    return;
  }
  const opens = getDay(tick) * TICKS_PER_DAY + OPENING_MINUTE;
  if (tick < opens) {
    world.errands.endTick[blob] = opens;
    return;
  }
  const { agents, errands, life } = world;
  const sites = countSites(errands);
  const fromX = toTile(agents.x[blob]);
  const fromY = toTile(agents.y[blob]);
  findSites(world, sites, fromX, fromY);
  findFriend(world, blob, tick, fromX, fromY);
  optionMode[OPTION_STAY] = life.housemates[blob] > 0 ? MODE_FAMILY : MODE_HOME;
  fillUrgencies(life, blob);
  for (let option = 0; option < OPTIONS; option++) score[option] = scoreOption(life, blob, option, left);
  rankOptions();
  takeOption(world, blob, tick, pickOption(world, blob, tick), sites, left);
}

// A later end tick marks a host kept in by a guest that arrived this tick.
export function decideLives(world: World): void {
  const { errands, life } = world;
  const tick = world.globals[TICK];
  const due = life.dueCount[0];
  for (let d = 0; d < due; d++) {
    const blob = life.due[d];
    if (errands.endTick[blob] === tick) decide(world, blob, tick);
  }
}
