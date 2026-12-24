import {
  ACTION_IDLE,
  ACTIVITY_VISIT,
  FOCUS_PENDING,
  GENERIC,
  NEEDS,
  NO_HOME,
  NO_HOUSEHOLD,
  NO_PLACE,
  STREETS,
  SUBPIXELS,
  SYSTEM_NAMES,
  takeCheckpoint,
  readCurrentTick,
  findFirstMember,
  listFriendRows,
  findHousehold,
  computeNeedLevel,
  getMinuteOfDay,
  findNearestAgent,
  requestTown,
  step,
  getFriendStrength,
  warmUp,
  type Ground,
  type Homes,
  type Shops,
  type SystemTimer,
  type Tier,
  type World,
} from '@nomos/sim-core';
import {
  FRIENDS_SHOWN,
  NO_ACTIVITY,
  TICK_MS,
  isChattingAt,
  createEconomyFeed,
  createSnapshotPool,
  hasEconomyDayEnded,
  giveBack,
  takeView,
  writeEconomyFeed,
  writeSnapshot,
  type AppMessage,
  type EconomyMessage,
  type Friend,
  type Purchase,
  type SnapshotPool,
  type Speed,
  type WorkerMessage,
} from '@nomos/sim-protocol';

// Per tick of speed, so 16× has 160 ms for its 16 ticks (M2.2b Ruling 6).
export const MAX_TURN_MS = 10;
// At most two slots, so a stall is never caught up (R2 §2).
export const MAX_GAP_MS = 250;
export const STATS_MS = 250;
// Shorter waits yield through the MessageChannel, since setTimeout clamps nested waits to 4 ms (R2 §2).
export const SLEEP_MIN_MS = 4;
// Empty nights (22:00 to 06:00) run this much faster (owner, 11 October 2026; M2.7 Ruling 3). Pacing only.
export const NIGHT_SPEEDUP = 8;
const NIGHT_FROM_MINUTE = 1_320;
const NIGHT_TO_MINUTE = 360;
// A town with streets is first shown at 07:00: at 06:00 every blob is indoors (coordinator, 11 October 2026). Pacing only.
const FIRST_VIEW_MINUTE = 420;
// 24 px: a walker is drawn 8 px off its sim line and its body reaches 22.6 px from the sim point (measured).
const INSPECT_RADIUS_Q8 = 24 * SUBPIXELS;
const NO_EMPLOYER = -1;
const NO_PARTNER = -1;
const NO_HOST = -1;

// A site with no shops wanders, as a stand-in town does.
export interface TownSite {
  readonly ground: Ground;
  readonly homes: Homes;
  readonly shops?: Shops;
}

export interface LoopHost {
  readNow(): number;
  sleep(fn: () => void, ms: number): void;
  yieldNow(fn: () => void): void;
  post(msg: WorkerMessage, transfer: Transferable[]): void;
  makeWorld(seed: number, tier: Tier, map: ArrayBuffer, agents?: number): World;
  readTown(map: ArrayBuffer): TownSite;
}

interface Session {
  readonly world: World;
  readonly pool: SnapshotPool;
  // Remade at each switch, so the panel's days start over.
  feed: EconomyMessage;
}

type SnapshotMessage = Extract<WorkerMessage, { type: 'snapshot' }>;
type StatsMessage = Extract<WorkerMessage, { type: 'stats' }>;
type InspectedMessage = Extract<WorkerMessage, { type: 'inspected' }>;
type LifeReply = Pick<
  InspectedMessage,
  'activity' | 'phase' | 'reason' | 'partner' | 'partnerKey' | 'needs' | 'traits' | 'friends' | 'host' | 'hostKey'
>;

// cpuSlowdown stands in for CDP's CPU throttling, which skips workers (R5 load notes §2).
export function createSimLoop(host: LoopHost, cpuSlowdown = 1): { handle(msg: AppMessage): void } {
  let session: Session | null = null;
  let running = false;
  let speed: Speed = 1;
  let turnPending = false;
  // A day ended since the feed was last posted, so the next turn posts it.
  let feedDue = false;
  let lastMs = 0;
  let accMs = 0;
  // Start of the work the next slowed wait covers.
  let workFromMs = 0;

  // Summed since the last stats message, which reports means.
  const systemMsSum = new Float64Array(SYSTEM_NAMES.length);
  let lapMs = 0;
  let ticksTimed = 0;
  let snapshotMsSum = 0;
  let snapshotsTimed = 0;
  let statsFromMs = 0;

  // Reused by every turn, so turns allocate nothing; postMessage copies.
  const snapshotMsg: SnapshotMessage = { type: 'snapshot', tick: 0, count: 0, buffer: new ArrayBuffer(0) };
  const snapshotTransfer: Transferable[] = [snapshotMsg.buffer];
  const statsMsg: StatsMessage = { type: 'stats', tick: 0, systemMs: {} };
  for (const name of [...SYSTEM_NAMES, 'snapshot']) statsMsg.systemMs[name] = 0;
  const noTransfer: Transferable[] = [];

  const timer: SystemTimer = {
    recordLap(system: number): void {
      const nowMs = host.readNow();
      systemMsSum[system] += nowMs - lapMs;
      lapMs = nowMs;
    },
  };

  function handle(msg: AppMessage): void {
    workFromMs = host.readNow();
    if (msg.type === 'init') {
      init(msg.seed, msg.tier, msg.map, msg.checks, msg.agents);
      return;
    }
    if (session === null) return;
    if (msg.type === 'pause') running = false;
    else if (msg.type === 'resume') resume();
    else if (msg.type === 'speed') speed = msg.speed;
    else if (msg.type === 'checkpoint') postCheckpoint(session.world);
    else if (msg.type === 'inspect') postInspected(session.world, msg.x, msg.y);
    else if (msg.type === 'inspectAgent') postAgentInspected(session.world, msg.agent);
    else if (msg.type === 'open') openTown(session, msg.place, msg.map);
    else giveBack(session.pool, msg.buffer);
  }

  function init(seed: number, tier: Tier, map: ArrayBuffer, checks: boolean, agents?: number): void {
    running = false;
    speed = 1;
    const world = host.makeWorld(seed, tier, map, agents);
    world.checks = checks;
    const feed = createEconomyFeed();
    feedDue = runToFirstView(world, feed);
    const pool = createSnapshotPool(world.agents.capacity);
    session = { world, pool, feed };
    post({ type: 'ready', agents: world.agents.count[0] }, []);
    // So a page that starts paused still draws its agents (M0.5).
    postSnapshot(world, pool);
    // After the replies, so the first frame never waits for it; a slowed worker holds the queue that long too.
    warmUp();
    if (cpuSlowdown > 1) waitAsSlowerCpu();
  }

  // Paused time is dropped.
  function resume(): void {
    if (running) return;
    running = true;
    lastMs = host.readNow();
    accMs = 0;
    statsFromMs = lastMs;
    if (!turnPending) scheduleTurn(TICK_MS);
  }

  function turn(): void {
    turnPending = false;
    if (!running || session === null) return;
    const world = session.world;
    const startMs = host.readNow();
    workFromMs = startMs;
    accMs = Math.min(accMs + (startMs - lastMs), MAX_GAP_MS);
    lastMs = startMs;
    const untilMs = startMs + MAX_TURN_MS * speed;
    let ticks = 0;
    while (accMs >= TICK_MS && host.readNow() < untilMs) {
      accMs -= TICK_MS;
      ticks += runSlot(world, session.feed, untilMs);
    }
    ticksTimed += ticks;
    if (ticks > 0) postSnapshot(world, session.pool);
    if (feedDue) {
      post(session.feed, noTransfer);
      feedDue = false;
    }
    if (startMs - statsFromMs >= STATS_MS) postStats(world, startMs);
    scheduleTurn(TICK_MS - accMs);
  }

  // A slot is 100 ms of wall time holding `speed` ticks, NIGHT_SPEEDUP times as many in an empty night. A cut slot is
  // spent, so a slow device plays slower and never catches up.
  function runSlot(world: World, feed: EconomyMessage, untilMs: number): number {
    const night = isStreetNight(world);
    const slotTicks = night ? speed * NIGHT_SPEEDUP : speed;
    let ran = 0;
    while (ran < slotTicks && host.readNow() < untilMs) {
      lapMs = host.readNow();
      step(world, timer);
      ran++;
      if (hasEconomyDayEnded(world)) {
        writeEconomyFeed(world, feed);
        feedDue = true;
      }
      if (night && getMinuteOfDay(readCurrentTick(world)) === NIGHT_TO_MINUTE) break;
    }
    return ran;
  }

  function scheduleTurn(waitMs: number): void {
    turnPending = true;
    if (waitMs >= SLEEP_MIN_MS) host.sleep(turn, waitMs);
    else host.yieldNow(turn);
  }

  // With every buffer at the app, the loop ticks and posts nothing.
  function postSnapshot(world: World, pool: SnapshotPool): void {
    const view = takeView(pool);
    if (view === null) return;
    const startMs = host.readNow();
    snapshotMsg.count = writeSnapshot(world, view);
    snapshotMsSum += host.readNow() - startMs;
    snapshotsTimed++;
    snapshotMsg.tick = readCurrentTick(world);
    snapshotMsg.buffer = view.buffer;
    snapshotTransfer[0] = view.buffer;
    post(snapshotMsg, snapshotTransfer);
  }

  function postStats(world: World, nowMs: number): void {
    const systemMs = statsMsg.systemMs;
    for (let system = 0; system < SYSTEM_NAMES.length; system++) {
      systemMs[SYSTEM_NAMES[system]] = computeMeanMs(systemMsSum[system], ticksTimed);
      systemMsSum[system] = 0;
    }
    systemMs.snapshot = computeMeanMs(snapshotMsSum, snapshotsTimed);
    statsMsg.tick = readCurrentTick(world);
    post(statsMsg, noTransfer);
    ticksTimed = 0;
    snapshotMsSum = 0;
    snapshotsTimed = 0;
    statsFromMs = nowMs;
  }

  function postCheckpoint(world: World): void {
    const state = takeCheckpoint(world);
    post({ type: 'checkpoint', tick: readCurrentTick(world), state }, [state]);
  }

  // Indoor blobs can't be clicked.
  function postInspected(world: World, x: number, y: number): void {
    const tick = readCurrentTick(world);
    const phase = world.globals[STREETS] === 1 ? world.errands.phase : undefined;
    const agent = findNearestAgent(world.agents, Math.round(x * SUBPIXELS), Math.round(y * SUBPIXELS), INSPECT_RADIUS_Q8, phase);
    post(agent < 0 ? buildEmptyBlobReply(tick) : buildBlobReply(world, tick, agent), noTransfer);
  }

  // A row with no blob answers -1. A row below the count may be another blob after a switch, so the page drops its card
  // when a town opens.
  function postAgentInspected(world: World, agent: number): void {
    const tick = readCurrentTick(world);
    const found = Number.isInteger(agent) && agent >= 0 && agent < world.agents.count[0];
    post(found ? buildBlobReply(world, tick, agent) : buildEmptyBlobReply(tick), noTransfer);
  }

  // A switch lands at a day boundary (M2.2c Ruling 2), so the rest of the day runs here at once, even when paused. One turn,
  // so no checkpoint or inspect falls between. The map is read first, so a bad one changes nothing; a refused request leaves
  // the town that was live.
  function openTown(session: Session, place: number, map: ArrayBuffer): void {
    const world = session.world;
    if (place !== world.focus[0]) {
      const { ground, homes, shops } = host.readTown(map);
      if (requestTown(world, place, ground, homes, shops)) {
        while (world.focus[FOCUS_PENDING] !== NO_PLACE) step(world);
        session.feed = createEconomyFeed();
        feedDue = runToFirstView(world, session.feed);
      }
    }
    const { width, height } = world.ground;
    post({ type: 'opened', place: world.focus[0], agents: world.agents.count[0], width, height, tick: readCurrentTick(world) }, noTransfer);
    postSnapshot(world, session.pool);
  }

  // Waits before the post: after the handler would be too late, as init posts ready and the spawn before returning.
  function post(msg: WorkerMessage, transfer: Transferable[]): void {
    if (cpuSlowdown > 1) waitAsSlowerCpu();
    host.post(msg, transfer);
    workFromMs = host.readNow();
  }

  // Spins until a CPU cpuSlowdown times slower would be done.
  function waitAsSlowerCpu(): void {
    let nowMs = host.readNow();
    const doneAtMs = nowMs + (cpuSlowdown - 1) * (nowMs - workFromMs);
    while (nowMs < doneAtMs) nowMs = host.readNow();
  }

  return { handle };
}

function computeMeanMs(totalMs: number, count: number): number {
  return count > 0 ? totalMs / count : 0;
}

function isStreetNight(world: World): boolean {
  if (world.globals[STREETS] !== 1) return false;
  const minute = getMinuteOfDay(readCurrentTick(world));
  return minute >= NIGHT_FROM_MINUTE || minute < NIGHT_TO_MINUTE;
}

function isBeforeFirstView(world: World): boolean {
  return world.globals[STREETS] === 1 && getMinuteOfDay(readCurrentTick(world)) < FIRST_VIEW_MINUTE;
}

// Runs with no snapshots; returns whether a day ended, so the next turn posts the feed rather than a day later.
function runToFirstView(world: World, feed: EconomyMessage): boolean {
  let fed = false;
  while (isBeforeFirstView(world)) {
    step(world);
    if (hasEconomyDayEnded(world)) {
      writeEconomyFeed(world, feed);
      fed = true;
    }
  }
  return fed;
}

function buildEmptyBlobReply(tick: number): InspectedMessage {
  return {
    type: 'inspected',
    tick,
    agent: -1,
    nameKey: 0,
    cents: 0,
    employer: NO_EMPLOYER,
    employerGood: GENERIC,
    wage: 0,
    look: 0,
    action: ACTION_IDLE,
    home: NO_HOME,
    members: [],
    bought: [],
    ...buildEmptyLifeReply(),
  };
}

function buildEmptyLifeReply(): LifeReply {
  return {
    activity: NO_ACTIVITY,
    phase: 0,
    reason: 0,
    partner: NO_PARTNER,
    partnerKey: 0,
    needs: [],
    traits: [],
    friends: [],
    host: NO_HOST,
    hostKey: 0,
  };
}

// Strongest first.
function listFriends(world: World, agent: number): Friend[] {
  const rows = new Int32Array(FRIENDS_SHOWN);
  const count = listFriendRows(world.life, agent, rows);
  const friends: Friend[] = [];
  for (let k = 0; k < count; k++) {
    friends.push({ row: rows[k], nameKey: world.agents.nameKey[rows[k]], strength: getFriendStrength(world.life, agent, rows[k]) });
  }
  return friends;
}

// Held from setting off on a visit until starting home.
function getHost(world: World, agent: number): number {
  const visiting = world.errands.activity[agent] === ACTIVITY_VISIT;
  return visiting ? world.life.host[agent] - 1 : NO_HOST;
}

// Needs carried to now; partner only while the bubble shows, so card and bubble agree.
function buildLifeReply(world: World, tick: number, agent: number): LifeReply {
  if (world.globals[STREETS] !== 1) return buildEmptyLifeReply();
  const { agents, errands, life } = world;
  const partner = isChattingAt(life, agent, tick) ? life.chatWith[agent] - 1 : NO_PARTNER;
  const host = getHost(world, agent);
  const needs: number[] = [];
  for (let need = 0; need < NEEDS; need++) needs.push(computeNeedLevel(life, errands, agent, need, tick));
  return {
    activity: errands.activity[agent],
    phase: errands.phase[agent],
    reason: life.reason[agent],
    partner,
    partnerKey: partner === NO_PARTNER ? 0 : agents.nameKey[partner],
    needs,
    traits: [life.sociable[agent], life.homebody[agent], life.restless[agent]],
    friends: listFriends(world, agent),
    host,
    hostKey: host === NO_HOST ? 0 : agents.nameKey[host],
  };
}

// Read-only between turns, so it may allocate. Only this and the snapshot writer read a look, to draw it.
function buildBlobReply(world: World, tick: number, agent: number): InspectedMessage {
  const { blob, households } = world;
  blob.at(agent);
  const employer = blob.employer;
  const household = findHousehold(households, agent);
  return {
    type: 'inspected',
    tick,
    agent,
    nameKey: blob.nameKey,
    cents: blob.cash,
    employer,
    employerGood: employer < 0 ? GENERIC : world.goods.good[employer],
    wage: employer < 0 ? 0 : world.firms.wage[employer],
    look: world.agents.look[agent],
    action: blob.action,
    home: household === NO_HOUSEHOLD ? NO_HOME : households.home[household],
    members: listHousemateKeys(world, household, agent),
    bought: listPurchases(world, agent),
    ...buildLifeReply(world, tick, agent),
  };
}

// The errand store holds firm row + 1, 0 none.
function listPurchases(world: World, agent: number): Purchase[] {
  const { dayFood, dayGoods } = world.errands;
  const bought: Purchase[] = [];
  if (dayFood[agent] > 0) bought.push(buildPurchase(world, dayFood[agent] - 1));
  if (dayGoods[agent] > 0) bought.push(buildPurchase(world, dayGoods[agent] - 1));
  return bought;
}

function buildPurchase(world: World, firm: number): Purchase {
  return { good: world.goods.good[firm], firm };
}

// Household order; none when alone or homeless.
function listHousemateKeys(world: World, household: number, agent: number): number[] {
  const keys: number[] = [];
  if (household === NO_HOUSEHOLD) return keys;
  const first = findFirstMember(world.households, household);
  const end = first + world.households.size[household];
  for (let member = first; member < end; member++) {
    if (member !== agent) keys.push(world.agents.nameKey[member]);
  }
  return keys;
}
