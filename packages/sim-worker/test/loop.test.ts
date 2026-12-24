import {
  ACTION_WALK,
  ACTIVITY_PLAZA,
  ACTIVITY_VISIT,
  ECONOMY_TICKS,
  FRIENDS,
  MAX_TOWNS,
  NEEDS,
  NEED_COMPANY,
  PHASE_ASLEEP,
  PHASE_GOING,
  PHASE_STAYING,
  PURCHASE_RING,
  STAT_WAGE_MEAN,
  SUBPIXELS,
  TICKS_PER_DAY,
  createShops,
  createStandInTown,
  createStandInTownHomes,
  createTown,
  createWorld,
  readCurrentTick,
  issue,
  findNearestAgent,
  requestTown,
  restoreWorld,
  standInGround,
  hashState,
  step,
  getWalletAccount,
  warmUp,
  type Ground,
  type Tier,
  type World,
} from '@nomos/sim-core';
import { TICK_MS, bindPageLifecycle, readIndoors, type AppMessage, type WorkerMessage } from '@nomos/sim-protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SLEEP_MIN_MS, STATS_MS, createSimLoop, type LoopHost, type TownSite } from '../src/index.ts';

// The real warm-up and step, wrapped so a test can see when the loop runs the first or stand in for its time, and give the
// second a cost on the fake clock.
vi.mock('@nomos/sim-core', async (importOriginal) => {
  const simCore = await importOriginal<typeof import('@nomos/sim-core')>();
  return { ...simCore, warmUp: vi.fn(simCore.warmUp), step: vi.fn(simCore.step) };
});

afterEach(() => {
  vi.mocked(warmUp).mockReset();
  vi.mocked(step).mockReset();
});

type Posted<T extends WorkerMessage['type']> = Extract<WorkerMessage, { type: T }>;
type FakeDoc = EventTarget & { visibilityState: string };
type Page = ReturnType<typeof createFakePage>;

const TOWN_PEOPLE = 300;
// The town an open message names has as many beds as its map has bytes, on a ground smaller than the first town's.
const OPENED_PEOPLE = 120;
const SMALL_GROUND: Ground = { width: 64, height: 64, walk: new Uint8Array(64 * 64).fill(1) };
// 07:00, when a town with streets is first shown, and 06:00, when a night slot ends.
const OPENING_TICK = 420;
const DAWN_TICK = 360;
// One general shop selling every good, which gives a town on the small ground streets.
const STREET_SHOPS = createShops([{ doorX: 32, doorY: 32, goods: 0xfe, stall: false }]);
// What an answer says of the street life of nobody, or of a blob in a town that wanders.
const NO_LIFE = { activity: -1, phase: 0, reason: 0, partner: -1, partnerKey: 0, needs: [], traits: [], friends: [], host: -1, hostKey: 0 };

function buildStandInSite(map: ArrayBuffer): TownSite {
  return { ground: SMALL_GROUND, homes: createStandInTownHomes(SMALL_GROUND, map.byteLength) };
}

function buildStreetSite(map: ArrayBuffer): TownSite {
  return { ...buildStandInSite(map), shops: STREET_SHOPS };
}

function buildStreetTown(seed: number, tier: Tier, people: number): World {
  return createTown(seed, tier, SMALL_GROUND, createStandInTownHomes(SMALL_GROUND, people), STREET_SHOPS);
}

// A manual clock and the loop's one pending callback. Scheduling a second turn while one is pending throws, so every
// test also checks that only one loop ever runs. The world is a town of TOWN_PEOPLE when town is set, the same town with
// streets when streets is set, and the plain world of createWorld otherwise.
function createFakePage({ init = true, town = false, streets = false } = {}) {
  let clock = 0;
  let pending: { at: number; fn: () => void } | null = null;
  let world: World | null = null;
  let yields = 0;
  const posted: WorkerMessage[] = [];
  const sleeps: number[] = [];

  function schedule(fn: () => void, at: number): void {
    if (pending !== null) throw new Error('the loop scheduled a second turn while one was pending');
    pending = { at, fn };
  }

  const host: LoopHost = {
    readNow: () => clock,
    sleep: (fn, ms) => {
      sleeps.push(ms);
      schedule(fn, clock + ms);
    },
    yieldNow: (fn) => {
      yields++;
      schedule(fn, clock);
    },
    // Cloned and transferred as postMessage would, so reused message objects and returned buffers behave as in a browser.
    post: (msg, transfer) => posted.push(structuredClone(msg, { transfer })),
    makeWorld: (seed, tier, _map, agents) => (world = createPageWorld(seed, tier, agents)),
    readTown: streets ? buildStreetSite : buildStandInSite,
  };
  const loop = createSimLoop(host);

  function createPageWorld(seed: number, tier: Tier, agents?: number): World {
    if (streets) return buildStreetTown(seed, tier, agents ?? TOWN_PEOPLE);
    if (town) return createStandInTown(seed, tier, standInGround(), agents ?? TOWN_PEOPLE);
    return createWorld(seed, tier, undefined, agents);
  }

  // Runs the pending callback whenever it falls due within ms. A late callback runs at the current time, and a loop that
  // keeps waking without the clock moving would spin a core, so it fails here instead of hanging the test.
  function advance(ms: number): void {
    const end = clock + ms;
    let wakesThisInstant = 0;
    while (pending !== null && pending.at <= end) {
      const { at, fn } = pending;
      pending = null;
      wakesThisInstant = at > clock ? 0 : wakesThisInstant + 1;
      if (wakesThisInstant > 1_000) throw new Error(`the loop spun at ${clock} ms without the clock moving`);
      clock = Math.max(clock, at);
      fn();
    }
    // A tick with a cost can carry the clock past the window.
    clock = Math.max(clock, end);
  }

  function readStartedWorld(): World {
    if (world === null) throw new Error('no world yet');
    return world;
  }

  if (init) loop.handle({ type: 'init', seed: 42, tier: 'phone', map: new ArrayBuffer(0), checks: true });
  return {
    handle: loop.handle,
    advance,
    // Holds every callback back, as a GC pause, a debugger or a frozen phone tab would.
    stall: (ms: number) => (clock += ms),
    posted,
    sleeps,
    yields: () => yields,
    world: readStartedWorld,
    tick: () => readCurrentTick(readStartedWorld()),
    listByType: <T extends WorkerMessage['type']>(type: T) => posted.filter((msg): msg is Posted<T> => msg.type === type),
  };
}

function createFakeDoc(): FakeDoc {
  return Object.assign(new EventTarget(), { visibilityState: 'visible' });
}

function setVisibility(doc: FakeDoc, state: string): void {
  doc.visibilityState = state;
  doc.dispatchEvent(new Event('visibilitychange'));
}

describe('the sim loop', () => {
  it('posts ready and waits', () => {
    const page = createFakePage({ init: false });
    page.handle({ type: 'resume' });
    page.handle({ type: 'checkpoint' });
    page.advance(1_000);
    expect(page.posted).toEqual([]);

    page.handle({ type: 'init', seed: 42, tier: 'phone', map: new ArrayBuffer(0), checks: true });
    expect(page.posted.map(({ type }) => type)).toEqual(['ready', 'snapshot']);
    expect(page.posted[0]).toEqual({ type: 'ready', agents: 10_000 });
    page.advance(1_000);
    expect(page.tick()).toBe(0);
    expect(page.posted).toHaveLength(2);
  });

  it('spawns the count init asks for, a tier smaller than its own', () => {
    const page = createFakePage({ init: false });
    page.handle({ type: 'init', seed: 42, tier: 'phone', map: new ArrayBuffer(0), checks: true, agents: 300 });
    expect(page.posted[0]).toEqual({ type: 'ready', agents: 300 });
    expect(page.listByType('snapshot')[0].count).toBe(300);

    const greedy = createFakePage({ init: false });
    const tooMany: AppMessage = { type: 'init', seed: 42, tier: 'phone', map: new ArrayBuffer(0), checks: true, agents: 10_001 };
    expect(() => greedy.handle(tooMany)).toThrow(RangeError);
  });

  it('posts the spawn after ready', () => {
    const page = createFakePage();
    const [ready, spawn] = page.posted;
    expect(ready).toEqual({ type: 'ready', agents: 10_000 });
    if (spawn.type !== 'snapshot') throw new Error(`expected a snapshot, not ${spawn.type}`);
    expect([spawn.tick, spawn.count]).toEqual([0, 10_000]);
    const { x, y } = page.world().agents;
    const view = new DataView(spawn.buffer);
    expect([view.getFloat32(0, true), view.getFloat32(4, true)]).toEqual([x[0] / 256, y[0] / 256]);
    page.advance(1_000);
    expect(page.posted).toHaveLength(2);
    page.handle({ type: 'resume' });
    page.advance(100);
    expect(page.listByType('snapshot').map(({ tick }) => tick)).toEqual([0, 1]);
  });

  it('posts ready and the spawn before it warms up', () => {
    const page = createFakePage({ init: false });
    const postedFirst: string[] = [];
    vi.mocked(warmUp).mockImplementationOnce(() => {
      for (const { type } of page.posted) postedFirst.push(type);
    });
    page.handle({ type: 'init', seed: 42, tier: 'phone', map: new ArrayBuffer(0), checks: true });
    expect(postedFirst).toEqual(['ready', 'snapshot']);
  });

  it("sets the world's checks from init", () => {
    const unchecked = createFakePage({ init: false });
    unchecked.handle({ type: 'init', seed: 42, tier: 'phone', map: new ArrayBuffer(0), checks: false });
    expect(unchecked.world().checks).toBe(false);

    const checked = createFakePage({ init: false });
    checked.handle({ type: 'init', seed: 42, tier: 'phone', map: new ArrayBuffer(0), checks: true });
    expect(checked.world().checks).toBe(true);
  });

  // Both orders finish the warm-up before the world's first tick, and the scratch both worlds share is written before
  // it is read, so a warm-up after the world exists changes no replay.
  it('replays the same whether it warms up before or after making the world', () => {
    warmUp();
    const warmedFirst = createWorld(42, 'phone');
    while (readCurrentTick(warmedFirst) < 1_000) step(warmedFirst);
    const page = createFakePage();
    page.handle({ type: 'resume' });
    page.advance(100_000);
    expect(page.tick()).toBe(1_000);
    expect(hashState(page.world())).toBe(hashState(warmedFirst));
  });

  it('handles what the page sends during the warm-up once it ends', () => {
    // A worker runs one task at a time, so whatever the page sends while init warms up waits in its queue, in order.
    function initWhileSending(send: (page: Page) => AppMessage[]): Page {
      const page = createFakePage({ init: false });
      let queued: AppMessage[] = [];
      vi.mocked(warmUp).mockImplementationOnce(() => {
        queued = send(page);
        page.stall(300);
      });
      page.handle({ type: 'init', seed: 42, tier: 'phone', map: new ArrayBuffer(0), checks: true });
      expect(page.posted.map(({ type }) => type)).toEqual(['ready', 'snapshot']);
      for (const msg of queued) page.handle(msg);
      return page;
    }

    const playing = initWhileSending((page) => [
      { type: 'resume' },
      { type: 'return', buffer: page.listByType('snapshot')[0].buffer },
      { type: 'checkpoint' },
    ]);
    expect(playing.listByType('checkpoint').map(({ tick }) => tick)).toEqual([0]);
    playing.advance(1_000);
    expect(playing.tick()).toBe(10);
    expect(playing.listByType('snapshot').map(({ tick }) => tick)).toEqual([0, 1, 2, 3]);

    const paused = initWhileSending(() => [{ type: 'resume' }, { type: 'pause' }]);
    paused.advance(1_000);
    expect(paused.tick()).toBe(0);
  });

  it('runs 10 ticks per second of wall time', () => {
    const page = createFakePage();
    page.handle({ type: 'resume' });
    page.advance(1_000);
    expect(page.tick()).toBe(10);
    page.advance(9_000);
    expect(page.tick()).toBe(100);
  });

  it('pauses while the page is hidden and resumes without catching up', () => {
    const page = createFakePage();
    const doc = createFakeDoc();
    bindPageLifecycle(doc, new EventTarget(), page.handle);
    page.handle({ type: 'resume' });
    page.advance(1_000);
    expect(page.tick()).toBe(10);
    setVisibility(doc, 'hidden');
    page.advance(60_000);
    expect(page.tick()).toBe(10);
    setVisibility(doc, 'visible');
    page.advance(1_000);
    expect(page.tick()).toBe(20);
  });

  it('never catches up after a stall', () => {
    const page = createFakePage();
    page.handle({ type: 'resume' });
    page.advance(1_000);
    for (const stallMs of [5_000, 3_600_000]) {
      const before = page.tick();
      page.stall(stallMs);
      page.advance(0);
      expect(page.tick() - before, `${stallMs} ms`).toBe(2);
      page.advance(1_000);
      expect(page.tick() - before, `${stallMs} ms`).toBe(12);
    }
  });

  it('sleeps between ticks at 1x', () => {
    const page = createFakePage();
    page.handle({ type: 'resume' });
    page.advance(1_000);
    expect(page.tick()).toBe(10);
    expect(page.sleeps.length).toBeGreaterThanOrEqual(10);
    expect(page.sleeps.every((ms) => ms >= SLEEP_MIN_MS)).toBe(true);
    expect(page.yields()).toBeLessThanOrEqual(10);
  });

  it('reaches the same state at 16x as at 1x', () => {
    const twin = createStandInTown(42, 'phone', standInGround(), TOWN_PEOPLE);
    while (readCurrentTick(twin) < 1_000) step(twin);

    const page = createFakePage({ town: true });
    page.handle({ type: 'speed', speed: 16 });
    page.handle({ type: 'resume' });
    page.advance(62 * TICK_MS);
    expect(page.tick()).toBe(62 * 16);
    // The first day ends inside a turn of 16 ticks, and its feed still comes once.
    expect(page.listByType('economy').map(({ day }) => day)).toEqual([0]);

    // 1,000 is no whole number of turns at 16×, so the last 8 ticks run at 1×.
    page.handle({ type: 'speed', speed: 1 });
    page.advance(8 * TICK_MS);
    expect(page.tick()).toBe(1_000);
    expect(hashState(page.world())).toBe(hashState(twin));
  });

  it("passes a town's empty night at 8 times the speed and reaches the state plain stepping does", () => {
    const page = createFakePage({ streets: true });
    page.handle({ type: 'resume' });
    const twin = buildStreetTown(42, 'phone', TOWN_PEOPLE);

    // The town is first shown at 07:00 and the day's 900 ticks to 22:00 take a slot of 100 ms each. Then a slot holds 8 ticks, so
    // the night's 480 take 6 s, and the day goes on at 1×.
    page.advance(90_000);
    expect(page.tick()).toBe(1_320);
    page.advance(1_000);
    expect(page.tick()).toBe(1_320 + 80);
    page.advance(5_000);
    expect(page.tick()).toBe(TICKS_PER_DAY + DAWN_TICK);
    page.advance(1_000);
    expect(page.tick()).toBe(TICKS_PER_DAY + DAWN_TICK + 10);

    // Two days in all, at 1×: the second day's 950 ticks and night, 101 s, end at the second 06:00.
    page.advance(101_000);
    const second = 2 * TICKS_PER_DAY + DAWN_TICK;
    expect(page.tick()).toBe(second);
    while (readCurrentTick(twin) < second) step(twin);
    expect(hashState(page.world())).toBe(hashState(twin));
  });

  it('ends a night slot at 06:00, where 16x would run on past it, and a town without streets has no fast night', () => {
    const page = createFakePage({ streets: true });
    page.handle({ type: 'speed', speed: 16 });
    page.handle({ type: 'resume' });

    // From 07:00, 57 slots of 16 ticks reach 1,332, the last one starting by day at 1,316. Night slots hold 128, so three end at
    // 1,716 and the fourth stops at 06:00, not 1,844.
    page.advance(57 * TICK_MS);
    expect(page.tick()).toBe(1_332);
    page.advance(3 * TICK_MS);
    expect(page.tick()).toBe(1_716);
    page.advance(TICK_MS);
    expect(page.tick()).toBe(TICKS_PER_DAY + DAWN_TICK);
    page.advance(TICK_MS);
    expect(page.tick()).toBe(TICKS_PER_DAY + DAWN_TICK + 16);

    // A town that wanders is at tick 0, in the night, and still runs a tick a slot at 1×.
    const wandering = createFakePage({ town: true });
    wandering.handle({ type: 'resume' });
    wandering.advance(1_000);
    expect(wandering.tick()).toBe(10);
  });

  it('keeps a speed sent while paused for Play', () => {
    const page = createFakePage({ town: true });
    page.handle({ type: 'speed', speed: 4 });
    page.advance(1_000);
    expect(page.tick()).toBe(0);

    page.handle({ type: 'resume' });
    page.advance(TICK_MS);
    expect(page.tick()).toBe(4);
  });

  it("runs fewer ticks than the speed asks when a turn can't fit them, and never makes them up", async () => {
    const { step: realStep } = await vi.importActual<typeof import('@nomos/sim-core')>('@nomos/sim-core');
    const page = createFakePage({ town: true });
    let tickMs = 40;
    vi.mocked(step).mockImplementation((world, timer) => {
      page.stall(tickMs);
      realStep(world, timer);
    });
    page.handle({ type: 'speed', speed: 16 });
    page.handle({ type: 'resume' });
    // A turn at 16× has 160 ms, which fits 4 ticks of 40 ms.
    page.advance(TICK_MS);
    expect(page.tick()).toBe(4);

    // The 12 lost ticks are not owed: with ticks free again, the next turn runs the two slots the wall clock owes.
    tickMs = 0;
    page.advance(TICK_MS);
    expect(page.tick()).toBe(4 + 2 * 16);
  });

  it('checkpoints on pagehide', () => {
    const page = createFakePage();
    const win = new EventTarget();
    bindPageLifecycle(createFakeDoc(), win, page.handle);
    page.handle({ type: 'resume' });
    page.advance(1_000);
    win.dispatchEvent(new Event('pagehide'));
    const saved = page.listByType('checkpoint');
    expect(saved.map(({ tick }) => tick)).toEqual([10]);
    expect(saved[0].state.byteLength).toBe(page.world().arena.top);
    const restored = restoreWorld(42, 'phone', saved[0].state);
    expect([readCurrentTick(restored), hashState(restored)]).toEqual([10, hashState(page.world())]);
    page.advance(1_000);
    expect(page.tick()).toBe(10);
  });

  it('posts snapshots only while a buffer is free', () => {
    const page = createFakePage();
    page.handle({ type: 'resume' });
    page.advance(1_000);
    const sent = page.listByType('snapshot');
    expect(page.tick()).toBe(10);
    expect(sent.map(({ tick }) => tick)).toEqual([0, 1, 2]);
    expect(sent.map(({ count, buffer }) => [count, buffer.byteLength])).toEqual(Array(3).fill([10_000, 120_000]));

    page.handle({ type: 'return', buffer: sent[0].buffer });
    page.advance(1_000);
    expect(page.tick()).toBe(20);
    expect(page.listByType('snapshot').map(({ tick }) => tick)).toEqual([0, 1, 2, 11]);
    page.handle({ type: 'return', buffer: sent[1].buffer });
    page.handle({ type: 'return', buffer: sent[2].buffer });
    page.advance(1_000);
    expect(page.listByType('snapshot').map(({ tick }) => tick)).toEqual([0, 1, 2, 11, 21, 22]);
  });

  it('reports per-system milliseconds', () => {
    const page = createFakePage();
    page.handle({ type: 'resume' });
    page.advance(1_000);
    const stats = page.listByType('stats');
    expect(stats.length).toBeGreaterThan(0);
    expect(stats.length).toBeLessThanOrEqual(1_000 / STATS_MS);
    for (const { systemMs } of stats) {
      expect(Object.keys(systemMs)).toEqual(['day', 'move', 'economy', 'life', 'chat', 'snapshot']);
      expect(Object.values(systemMs).every((ms) => Number.isFinite(ms) && ms >= 0)).toBe(true);
    }
  });

  it("posts a town's economy once after each day's last economy tick", () => {
    const page = createFakePage({ town: true });
    page.handle({ type: 'resume' });
    page.advance((ECONOMY_TICKS - 1) * TICK_MS);
    expect([page.tick(), page.listByType('economy')]).toEqual([ECONOMY_TICKS - 1, []]);

    page.advance(TICK_MS);
    expect(page.tick()).toBe(ECONOMY_TICKS);
    const [first, ...others] = page.listByType('economy');
    expect(others).toEqual([]);
    expect([first.day, first.days, first.trades]).toEqual([0, 1, PURCHASE_RING]);
    expect(first.meanWageCents[0]).toBe(page.world().economyScratch.stats[STAT_WAGE_MEAN]);

    page.advance(TICKS_PER_DAY * TICK_MS);
    const posted = page.listByType('economy');
    expect(posted.map(({ day, days }) => [day, days])).toEqual([[0, 1], [1, 2]]);
    expect(posted[1].meanWageCents[0]).toBe(first.meanWageCents[0]);
  });

  it('posts no economy from a world that is not a town', () => {
    const page = createFakePage();
    page.handle({ type: 'resume' });
    page.advance((ECONOMY_TICKS + 2) * TICK_MS);
    expect(page.tick()).toBe(ECONOMY_TICKS + 2);
    expect(page.listByType('economy')).toEqual([]);
  });

  it('runs the rest of the day on open, then posts opened with the new town, its blobs and a fresh economy', () => {
    const page = createFakePage({ town: true });
    page.handle({ type: 'resume' });
    page.advance(700 * TICK_MS);
    expect(page.tick()).toBe(700);
    expect(page.listByType('economy').map(({ day, days }) => [day, days])).toEqual([[0, 1]]);
    // The app has drawn the three snapshots so far and sent their buffers back.
    for (const { buffer } of page.listByType('snapshot')) page.handle({ type: 'return', buffer });
    const before = page.posted.length;
    const twin = createStandInTown(42, 'phone', standInGround(), TOWN_PEOPLE);
    while (readCurrentTick(twin) < 700) step(twin);

    page.handle({ type: 'open', place: 1, map: new ArrayBuffer(OPENED_PEOPLE) });
    // The boundary is the step at tick 1,440, which leaves the world at 1,441, and no snapshot came while the day ran.
    const landedAt = TICKS_PER_DAY + 1;
    expect(page.tick()).toBe(landedAt);
    const [opened, spawn, ...others] = page.posted.slice(before);
    expect(opened).toEqual({ type: 'opened', place: 1, agents: OPENED_PEOPLE, width: 64, height: 64, tick: landedAt });
    expect(spawn).toMatchObject({ type: 'snapshot', tick: landedAt, count: OPENED_PEOPLE });
    expect(others).toEqual([]);

    requestTown(twin, 1, SMALL_GROUND, buildStandInSite(new ArrayBuffer(OPENED_PEOPLE)).homes);
    while (readCurrentTick(twin) < landedAt) step(twin);
    expect(hashState(page.world())).toBe(hashState(twin));

    // The panel starts over with the new town, so its first day comes alone, where the old feed would hold two.
    page.advance((ECONOMY_TICKS - 1) * TICK_MS);
    expect(page.listByType('economy').map(({ day, days }) => [day, days])).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it('switches on open while paused, and stays paused', () => {
    const page = createFakePage({ town: true });
    const world = page.world();
    while (readCurrentTick(world) < 700) step(world);

    page.handle({ type: 'open', place: 1, map: new ArrayBuffer(OPENED_PEOPLE) });
    const landedAt = TICKS_PER_DAY + 1;
    expect(page.listByType('opened')).toEqual([
      { type: 'opened', place: 1, agents: OPENED_PEOPLE, width: 64, height: 64, tick: landedAt },
    ]);
    // A paused page still gets the new town to draw, as init gives it the spawn.
    expect(page.listByType('snapshot').map(({ tick, count }) => [tick, count])).toEqual([
      [0, TOWN_PEOPLE],
      [landedAt, OPENED_PEOPLE],
    ]);
    page.advance(10_000);
    expect(page.tick()).toBe(landedAt);

    page.handle({ type: 'resume' });
    page.advance(TICK_MS);
    expect(page.tick()).toBe(landedAt + 1);
  });

  it('answers an open for the live town, or one the sim refuses, with the live town, and switches nothing', () => {
    const page = createFakePage({ town: true });
    const world = page.world();
    while (readCurrentTick(world) < 700) step(world);
    const live = { type: 'opened', place: 0, agents: TOWN_PEOPLE, width: 256, height: 256, tick: 700 };

    page.handle({ type: 'open', place: 0, map: new ArrayBuffer(OPENED_PEOPLE) });
    page.handle({ type: 'open', place: MAX_TOWNS, map: new ArrayBuffer(OPENED_PEOPLE) });
    expect(page.listByType('opened')).toEqual([live, live]);
    // Nothing was logged either, so no request waits for a day boundary.
    expect([page.tick(), world.inputs.cursor[0]]).toEqual([700, 0]);
  });

  it('opens a town with streets at 07:00, running its night at once and posting the economy day that fell in it on Play', () => {
    const page = createFakePage({ streets: true });

    expect(page.tick()).toBe(OPENING_TICK);
    expect(page.posted.map(({ type }) => type)).toEqual(['ready', 'snapshot']);
    expect(page.posted[1]).toMatchObject({ type: 'snapshot', tick: OPENING_TICK, count: TOWN_PEOPLE });
    // By 07:00 most blobs are out on their trips, where at 06:00 every one was still indoors.
    const words = new Uint32Array(page.listByType('snapshot')[0].buffer);
    const outdoors = Array.from({ length: TOWN_PEOPLE }, (_, blob) => readIndoors(words[3 * blob + 2])).filter((indoors) => indoors === 0);
    expect(outdoors.length).toBeGreaterThan(TOWN_PEOPLE / 2);
    const twin = buildStreetTown(42, 'phone', TOWN_PEOPLE);
    while (readCurrentTick(twin) < OPENING_TICK) step(twin);
    expect(hashState(page.world())).toBe(hashState(twin));

    // Day 0's economy ended in the night, so its row waits for the first turn, and no turn after posts it again.
    page.handle({ type: 'resume' });
    page.advance(TICK_MS);
    expect(page.listByType('economy')).toMatchObject([{ type: 'economy', day: 0, days: 1 }]);
    page.advance(5 * TICK_MS);
    expect(page.listByType('economy')).toHaveLength(1);
  });

  it('runs a switched town with streets up to its 07:00, but a request for the live town stays where it is', () => {
    const page = createFakePage({ streets: true });
    const world = page.world();
    const twin = buildStreetTown(42, 'phone', TOWN_PEOPLE);
    // 00:10 of day 1, when the live town's streets are asleep again.
    const restingAt = TICKS_PER_DAY + 10;
    for (const each of [world, twin]) while (readCurrentTick(each) < restingAt) step(each);

    page.handle({ type: 'open', place: 0, map: new ArrayBuffer(OPENED_PEOPLE) });
    expect(page.listByType('opened')).toEqual([{ type: 'opened', place: 0, agents: TOWN_PEOPLE, width: 64, height: 64, tick: restingAt }]);

    // The switch lands at day 2's boundary, and the new town's night runs on from the step after it to 07:00.
    page.handle({ type: 'open', place: 1, map: new ArrayBuffer(OPENED_PEOPLE) });
    const landedAt = 2 * TICKS_PER_DAY + OPENING_TICK;
    const opened = page.listByType('opened')[1];
    expect(opened).toEqual({ type: 'opened', place: 1, agents: OPENED_PEOPLE, width: 64, height: 64, tick: landedAt });
    const [live, switched] = page.listByType('snapshot').slice(1);
    expect([live.tick, switched.tick, switched.count]).toEqual([restingAt, landedAt, OPENED_PEOPLE]);

    requestTown(twin, 1, SMALL_GROUND, buildStreetSite(new ArrayBuffer(OPENED_PEOPLE)).homes, STREET_SHOPS);
    while (readCurrentTick(twin) < landedAt) step(twin);
    expect(hashState(world)).toBe(hashState(twin));

    // The first row the panel gets is the new town's, the one that ended in its night, and the old town's waiting one is gone.
    expect(page.listByType('economy')).toEqual([]);
    page.handle({ type: 'resume' });
    page.advance(TICK_MS);
    expect(page.listByType('economy').map(({ day, days }) => [day, days])).toEqual([[2, 1]]);
  });

  it('finds a blob out to 24 px from a click and none past it, and the nearer of two in reach wins', () => {
    const page = createFakePage();
    const { agents } = page.world();
    // Far from every blob of the town, so only the three placed here are within reach.
    const click = { x: -5_000, y: -5_000 };
    const place = (agent: number, dx: number, dy: number): void => {
      agents.x[agent] = (click.x + dx) * SUBPIXELS;
      agents.y[agent] = (click.y + dy) * SUBPIXELS;
    };
    const countFound = (): number => {
      page.handle({ type: 'inspect', ...click });
      const replies = page.listByType('inspected');
      return replies[replies.length - 1].agent;
    };
    const [outside, edge, nearer] = [3, 5, 8];

    place(outside, 0, 25);
    expect(countFound()).toBe(-1);
    place(edge, 24, 0);
    expect(countFound()).toBe(edge);
    place(nearer, -14, 14);
    expect(countFound()).toBe(nearer);
  });

  it('answers inspect with the nearest blob within the click radius', () => {
    const page = createFakePage();
    const { agents, cash } = page.world();
    // A blob past the first, holding a balance no other wallet holds, so an answer from the wrong row or wallet shows.
    const agent = 7;
    issue(cash, getWalletAccount(cash, agent), 1_234);
    agents.look[agent] = 77;
    agents.action[agent] = ACTION_WALK;
    expect(findNearestAgent(agents, agents.x[agent], agents.y[agent], 4_096)).toBe(agent);
    page.handle({ type: 'inspect', x: agents.x[agent] / 256, y: agents.y[agent] / 256 });
    // No economy has run here, so the blob has no employer and no wage, and a world that is no town has no households.
    expect(page.listByType('inspected')).toEqual([
      {
        type: 'inspected',
        tick: 0,
        agent,
        nameKey: agents.nameKey[agent],
        cents: 101_234,
        employer: -1,
        employerGood: 0,
        wage: 0,
        look: 77,
        action: ACTION_WALK,
        home: -1,
        members: [],
        bought: [],
        ...NO_LIFE,
      },
    ]);
  });

  it('finds no blob that is indoors in a town with streets, and finds it once it is out on a trip', () => {
    const page = createFakePage({ streets: true });
    const { agents, errands } = page.world();
    const agent = 7;
    const at = { x: agents.x[agent] / 256, y: agents.y[agent] / 256 };

    // Everyone indoors, so a click right on a blob finds no one.
    errands.phase.fill(PHASE_ASLEEP);
    page.handle({ type: 'inspect', ...at });
    expect(page.listByType('inspected').map((reply) => reply.agent)).toEqual([-1]);

    errands.phase[agent] = PHASE_GOING;
    page.handle({ type: 'inspect', ...at });
    expect(page.listByType('inspected').map((reply) => reply.agent)).toEqual([-1, agent]);
  });

  it("answers a household's home and the name keys of its others, in order, and none for someone who lives alone", () => {
    const page = createFakePage({ town: true });
    const { agents, households } = page.world();
    // Households of 1, 3 and 2 people over agents 0 to 5, so the household of 3 holds agents 1 to 3; agent 6 is in none.
    households.count[0] = 3;
    households.size.set([1, 3, 2]);
    households.home.set([5, 9, 4]);
    // The agent the answer names, its home and the name keys of its others.
    const inspectAt = (agent: number) => {
      page.handle({ type: 'inspect', x: agents.x[agent] / 256, y: agents.y[agent] / 256 });
      const answers = page.listByType('inspected');
      const { agent: named, home, members } = answers[answers.length - 1];
      return [named, home, members];
    };

    expect(inspectAt(2)).toEqual([2, 9, [agents.nameKey[1], agents.nameKey[3]]]);
    expect(inspectAt(0)).toEqual([0, 5, []]);
    expect(inspectAt(5)).toEqual([5, 4, [agents.nameKey[4]]]);
    expect(inspectAt(6)).toEqual([6, -1, []]);
  });

  it("answers an employed blob's firm row, that firm's good and its wage", () => {
    const page = createFakePage();
    const { agents, firms, goods } = page.world();
    // Neighbouring firms hold other wages and goods, so an answer from the wrong row or the wrong firm shows.
    const agent = 7;
    agents.employer[agent] = 3;
    firms.wage[2] = 99_900;
    firms.wage[3] = 142_800;
    firms.wage[4] = 150_000;
    goods.good[2] = 1;
    goods.good[3] = 3;
    goods.good[4] = 6;
    page.handle({ type: 'inspect', x: agents.x[agent] / 256, y: agents.y[agent] / 256 });
    expect(page.listByType('inspected')).toMatchObject([
      {
        type: 'inspected',
        tick: 0,
        agent,
        nameKey: agents.nameKey[agent],
        cents: 100_000,
        employer: 3,
        employerGood: 3,
        wage: 142_800,
      },
    ]);
  });

  it("answers the good and firm row of a blob's food and goods bought today, food first, and none for a blob that bought nothing", () => {
    const page = createFakePage();
    const { errands, goods } = page.world();
    // Bread from firm row 4 and cloth from firm row 9, which the columns hold as the row + 1. The rows either side sell other
    // goods, so an answer from the wrong row shows.
    goods.good.set([2, 3, 4, 6, 1, 6, 6, 7, 3, 5]);
    const buyer = 7;
    errands.dayFood[buyer] = 4 + 1;
    errands.dayGoods[buyer] = 9 + 1;
    const inspectPurchases = (agent: number) => {
      page.handle({ type: 'inspectAgent', agent });
      const replies = page.listByType('inspected');
      return replies[replies.length - 1].bought;
    };

    expect(inspectPurchases(buyer)).toEqual([
      { good: 1, firm: 4 },
      { good: 5, firm: 9 },
    ]);
    errands.dayGoods[buyer] = 0;
    expect(inspectPurchases(buyer)).toEqual([{ good: 1, firm: 4 }]);
    expect(inspectPurchases(buyer + 1)).toEqual([]);
  });

  it("answers a street blob's activity, phase, reason and traits, and its needs carried on to now", () => {
    const page = createFakePage({ streets: true });
    const { errands, life } = page.world();
    const agent = 7;
    // At the plaza for 10 ticks since the needs last settled: it eases fun by 260 a tick and company by 220, and hunger and rest rise
    // by 20 and 10. The rows either side are untouched, so an answer from the wrong row shows.
    errands.phase[agent] = PHASE_STAYING;
    errands.activity[agent] = ACTIVITY_PLAZA;
    life.reason[agent] = NEED_COMPANY + 1;
    life.settleTick[agent] = page.tick() - 10;
    life.needs.set([1_000, 2_000, 30_000, 40_000], agent * NEEDS);
    life.sociable[agent] = 200;
    life.homebody[agent] = 30;
    life.restless[agent] = 128;

    page.handle({ type: 'inspectAgent', agent });
    expect(page.listByType('inspected')[0]).toMatchObject({
      agent,
      activity: ACTIVITY_PLAZA,
      phase: PHASE_STAYING,
      reason: NEED_COMPANY + 1,
      partner: -1,
      partnerKey: 0,
      needs: [1_200, 2_100, 27_400, 37_800],
      traits: [200, 30, 128],
    });
  });

  it("lists a street blob's three strongest friends, strongest first with their name keys, and leaves out those it only knows", () => {
    const page = createFakePage({ streets: true });
    const { agents, life } = page.world();
    const agent = 7;
    const slots = agent * FRIENDS;
    page.handle({ type: 'inspectAgent', agent });
    expect(page.listByType('inspected')[0].friends).toEqual([]);

    // Rows 12, 3, 20 and 25 are friends at 200, 90, 60 and 255, row 30 only an acquaintance at 40, and a slot is free. The ids are
    // the rows + 1.
    life.friendId.set([13, 4, 21, 26, 31, 0], slots);
    life.friendStrength.set([200, 90, 60, 255, 40, 0], slots);
    page.handle({ type: 'inspectAgent', agent });
    expect(page.listByType('inspected')[1].friends).toEqual([
      { row: 25, nameKey: agents.nameKey[25], strength: 255 },
      { row: 12, nameKey: agents.nameKey[12], strength: 200 },
      { row: 3, nameKey: agents.nameKey[3], strength: 90 },
    ]);
  });

  it('names the host of a visit while the visitor is on it, and none once it starts home or when it is on no visit', () => {
    const page = createFakePage({ streets: true });
    const { agents, errands, life } = page.world();
    const [agent, host] = [7, 12];
    const inspectHost = (): number[] => {
      page.handle({ type: 'inspectAgent', agent });
      const replies = page.listByType('inspected');
      return [replies[replies.length - 1].host, replies[replies.length - 1].hostKey];
    };

    // The life store keeps the host as the row + 1, which it clears when the visitor starts home.
    errands.activity[agent] = ACTIVITY_VISIT;
    errands.phase[agent] = PHASE_GOING;
    life.host[agent] = host + 1;
    expect(inspectHost()).toEqual([host, agents.nameKey[host]]);
    life.host[agent] = 0;
    expect(inspectHost()).toEqual([-1, 0]);
    // A host that was left in the store is not read once the blob is on another outing.
    life.host[agent] = host + 1;
    errands.activity[agent] = ACTIVITY_PLAZA;
    expect(inspectHost()).toEqual([-1, 0]);
  });

  it('names the chat partner while the snapshot shows the chat, and none before a chat or once it has ended', () => {
    const page = createFakePage({ streets: true });
    const { agents, life } = page.world();
    const [agent, partner] = [7, 12];
    const now = page.tick();
    const inspectPartner = (): number[] => {
      page.handle({ type: 'inspectAgent', agent });
      const replies = page.listByType('inspected');
      return [replies[replies.length - 1].partner, replies[replies.length - 1].partnerKey];
    };

    expect(inspectPartner()).toEqual([-1, 0]);
    // The partner is stored as the row + 1, and stays after the chat, so only the tick says whether the chat is on.
    life.chatWith[agent] = partner + 1;
    life.chatUntil[agent] = now + 5;
    expect(inspectPartner()).toEqual([partner, agents.nameKey[partner]]);
    life.chatUntil[agent] = now;
    expect(inspectPartner()).toEqual([partner, agents.nameKey[partner]]);
    life.chatUntil[agent] = now - 1;
    expect(inspectPartner()).toEqual([-1, 0]);
  });

  it('has no street life to report for a blob in a town that wanders', () => {
    const page = createFakePage({ town: true });
    page.handle({ type: 'inspectAgent', agent: 3 });
    expect(page.listByType('inspected')[0]).toMatchObject({ agent: 3, ...NO_LIFE });
  });

  it('answers -1 off the map, with every other field empty', () => {
    const page = createFakePage();
    page.handle({ type: 'inspect', x: -1_000, y: -1_000 });
    expect(page.listByType('inspected')).toEqual([
      {
        type: 'inspected',
        tick: 0,
        agent: -1,
        nameKey: 0,
        cents: 0,
        employer: -1,
        employerGood: 0,
        wage: 0,
        look: 0,
        action: 0,
        home: -1,
        members: [],
        bought: [],
        ...NO_LIFE,
      },
    ]);
  });

  it('ignores inspect before init', () => {
    const page = createFakePage({ init: false });
    page.handle({ type: 'inspect', x: 0, y: 0 });
    expect(page.posted).toEqual([]);
  });

  it('answers while the run plays', () => {
    const page = createFakePage();
    page.handle({ type: 'resume' });
    page.advance(500);
    const { agents } = page.world();
    page.handle({ type: 'inspect', x: agents.x[0] / 256, y: agents.y[0] / 256 });
    const [answer] = page.listByType('inspected');
    expect(page.tick()).toBe(5);
    expect(answer.tick).toBe(page.tick());
    page.advance(500);
    expect(page.tick()).toBe(10);
  });

  it('answers inspectAgent with the fields inspect gives for that blob, while the run plays', () => {
    const page = createFakePage({ town: true });
    page.handle({ type: 'resume' });
    page.advance(500);
    const { agents, cash } = page.world();
    // A row past the first, with its own name and its own wallet, so an answer from the wrong row shows.
    const agent = 7;
    const wallet = getWalletAccount(cash, agent);
    issue(cash, wallet, 1_234);
    expect(findNearestAgent(agents, agents.x[agent], agents.y[agent], 4_096)).toBe(agent);

    page.handle({ type: 'inspect', x: agents.x[agent] / 256, y: agents.y[agent] / 256 });
    page.handle({ type: 'inspectAgent', agent });
    const [byPoint, byRow] = page.listByType('inspected');
    expect(byRow).toEqual(byPoint);
    expect(byRow).toMatchObject({ tick: 5, agent, nameKey: agents.nameKey[agent], cents: cash.balance[wallet] });
    // A read-only query: the run goes on as it was.
    page.advance(500);
    expect(page.tick()).toBe(10);
  });

  it("answers inspectAgent -1 for a row past the town's count, as an old town's rows are after a switch", () => {
    const page = createFakePage({ town: true });
    const world = page.world();
    const oldRow = TOWN_PEOPLE - 1;
    page.handle({ type: 'inspectAgent', agent: oldRow });
    expect(page.listByType('inspected')[0].agent).toBe(oldRow);

    while (readCurrentTick(world) < 700) step(world);
    page.handle({ type: 'open', place: 1, map: new ArrayBuffer(OPENED_PEOPLE) });
    for (const agent of [oldRow, OPENED_PEOPLE, OPENED_PEOPLE - 1]) page.handle({ type: 'inspectAgent', agent });
    const [, pastCount, atCount, lastRow] = page.listByType('inspected');
    const nobody = {
      type: 'inspected',
      tick: TICKS_PER_DAY + 1,
      agent: -1,
      nameKey: 0,
      cents: 0,
      employer: -1,
      employerGood: 0,
      wage: 0,
      look: 0,
      action: 0,
      home: -1,
      members: [],
      bought: [],
      ...NO_LIFE,
    };
    expect([pastCount, atCount]).toEqual([nobody, nobody]);
    expect(lastRow.agent).toBe(OPENED_PEOPLE - 1);
  });

  it('treats a repeated pause or resume as one', () => {
    const page = createFakePage();
    const doc = createFakeDoc();
    const win = new EventTarget();
    bindPageLifecycle(doc, win, page.handle);
    page.handle({ type: 'resume' });
    page.handle({ type: 'resume' });
    page.advance(1_000);
    setVisibility(doc, 'hidden');
    win.dispatchEvent(new Event('pagehide'));
    expect(page.listByType('checkpoint').map(({ tick }) => tick)).toEqual([10]);
    page.advance(5_000);
    expect(page.tick()).toBe(10);

    setVisibility(doc, 'visible');
    page.advance(50);
    page.handle({ type: 'pause' });
    page.handle({ type: 'resume' });
    page.advance(1_000);
    expect(page.tick()).toBe(20);
  });

  it("delays a slowed worker's replies, and its next message by its warm-up", () => {
    const WORK_MS = 100;
    const WARM_MS = 200;
    // Ms from init to ready and to init's return, when the worker can take its next message, on a clock that each
    // reading moves 0.25 ms, so a busy-wait on it always ends.
    function measureInitTimesMs(cpuSlowdown: number): { readyMs: number; doneMs: number } {
      let clock = 0;
      let readyMs = -1;
      const host: LoopHost = {
        readNow: () => (clock += 0.25),
        sleep: () => {},
        yieldNow: () => {},
        post: (msg) => {
          if (msg.type === 'ready') readyMs = clock;
        },
        makeWorld: (seed, tier) => {
          clock += WORK_MS;
          return createWorld(seed, tier);
        },
        readTown: buildStandInSite,
      };
      vi.mocked(warmUp).mockImplementationOnce(() => {
        clock += WARM_MS;
      });
      createSimLoop(host, cpuSlowdown).handle({
        type: 'init',
        seed: 42,
        tier: 'phone',
        map: new ArrayBuffer(0),
        checks: true,
      });
      return { readyMs, doneMs: clock };
    }

    const slowed = measureInitTimesMs(4);
    expect(slowed.readyMs).toBeGreaterThanOrEqual(4 * WORK_MS);
    expect(slowed.readyMs).toBeLessThan(4 * WORK_MS + WARM_MS);
    expect(slowed.doneMs - slowed.readyMs).toBeGreaterThanOrEqual(4 * WARM_MS);
    const full = measureInitTimesMs(1);
    expect(full.readyMs).toBeGreaterThan(WORK_MS);
    expect(full.readyMs).toBeLessThan(2 * WORK_MS);
    expect(full.doneMs - full.readyMs).toBeLessThan(2 * WARM_MS);
  });
});
