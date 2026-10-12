import { readFileSync } from 'node:fs';
import {
  ACTIVITY_DOORSTEP,
  ACTIVITY_PLAZA,
  ACTIVITY_SLEEP,
  ACTIVITY_STAY,
  ACTIVITY_VISIT,
  CALL_TICKS,
  CHAT_STRENGTH,
  FADE_PER_DAY,
  FRIENDS,
  FRIEND_STRENGTH,
  MAX_VISIT_TICKS,
  MIN_VISIT_TICKS,
  MODE_VISIT,
  NEEDS,
  NEED_COMPANY,
  NEED_RATES,
  PHASE_ASLEEP,
  PHASE_COMING,
  PHASE_LEAVING,
  PHASE_STAYING,
  STRENGTH_MAX,
  TICK,
  VISIT_STRENGTH,
  checkpoint,
  createHomes,
  createLife,
  createShops,
  createStandInTownHomes,
  createTown,
  currentTick,
  decideLives,
  fadeFriends,
  friendRowsOf,
  householdOf,
  levelAt,
  meet,
  pairChats,
  parkFree,
  pointInTileQ8,
  releaseCell,
  reserveArena,
  restoreWorld,
  settleNeeds,
  sitOnDoorstep,
  stateHash,
  step,
  strengthOf,
  tileOf,
  walkStreets,
  type Ground,
  type Life,
  type World,
} from '@nomos/sim-core';
import { describe, expect, it } from 'vitest';
import {
  ENTITY_HOME,
  EMOTE_QUESTION,
  FACING_UP,
  createSnapshotPool,
  emoteOf,
  facingOf,
  indoorsOf,
  leisureOf,
  parseMap,
  premisesOf,
  takeView,
  writeSnapshot,
  type MapV1,
} from '../src/index.ts';

const townFile = new URL('../../../assets/maps/town.nmap', import.meta.url);
const TICKS_PER_DAY = 1_440;
// 19:10, with the evening ahead of a chat, and 04:10, when a blob wakes to plan its day.
const EVENING = 1_150;
const MORNING = 250;
// A blob that sits out until 20:50, which leaves a chat every length it may have.
const UNTIL = 1_250;
const DOORSTEP_NEED = 30_000;
const NEVER = 1_000_000;

describe('the friends a blob remembers', () => {
  function lifeOf(blobs: number): Life {
    return createLife(reserveArena(1 << 20), blobs);
  }

  it('adds 32 to both sides of a meeting up to 255, and takes a free slot, or one under 32, for a newcomer', () => {
    const life = lifeOf(10);
    meet(life, 0, 1, CHAT_STRENGTH);
    expect([strengthOf(life, 0, 1), strengthOf(life, 1, 0)]).toEqual([CHAT_STRENGTH, CHAT_STRENGTH]);
    for (let met = 0; met < 9; met++) meet(life, 0, 1, CHAT_STRENGTH);
    expect([strengthOf(life, 0, 1), strengthOf(life, 1, 0)]).toEqual([STRENGTH_MAX, STRENGTH_MAX]);

    // Blob 0 fills its six slots with friends 1 to 6, then meets a newcomer, 7. It has no room, while the newcomer does.
    for (let other = 2; other <= FRIENDS; other++) meet(life, 0, other, 100);
    expect(Array.from({ length: FRIENDS }, (_, slot) => life.friendId[slot])).toEqual([2, 3, 4, 5, 6, 7]);
    meet(life, 0, 7, CHAT_STRENGTH);
    expect([strengthOf(life, 0, 7), strengthOf(life, 7, 0)]).toEqual([0, CHAT_STRENGTH]);

    // With one slot down to 20, a newcomer takes that one and the friend of 100 stays.
    life.friendStrength[2] = 20;
    meet(life, 0, 8, CHAT_STRENGTH);
    expect([strengthOf(life, 0, 3), strengthOf(life, 0, 8), strengthOf(life, 0, 2)]).toEqual([0, CHAT_STRENGTH, 100]);
  });

  it("lists the strongest friends first, the lower slot at a tie, as many as the list holds, and none under a friend's 48", () => {
    const life = lifeOf(10);
    // Rows 1 to 5 in slots 0 to 4 at 100, 100, 200, 47 and 48, and the sixth slot free.
    life.friendId.set([2, 3, 4, 5, 6, 0], 0);
    life.friendStrength.set([100, 100, 200, 47, 48, 0], 0);
    const three = new Int32Array(3);
    expect(friendRowsOf(life, 0, three)).toBe(3);
    expect(Array.from(three)).toEqual([3, 1, 2]);
    const all = new Int32Array(8);
    expect(friendRowsOf(life, 0, all)).toBe(4);
    expect(Array.from(all.subarray(0, 4))).toEqual([3, 1, 2, 5]);
    expect(friendRowsOf(life, 1, all)).toBe(0);
  });

  it('takes 4 off every slot each morning and frees a slot that reaches 0', () => {
    const life = lifeOf(3);
    meet(life, 0, 1, 100);
    meet(life, 0, 2, FADE_PER_DAY);
    fadeFriends(life, 0);
    expect([strengthOf(life, 0, 1), strengthOf(life, 0, 2)]).toEqual([100 - FADE_PER_DAY, 0]);
    expect(Array.from(life.friendId.subarray(0, FRIENDS))).toEqual([2, 0, 0, 0, 0, 0]);
    expect(Array.from(life.friendStrength.subarray(0, FRIENDS))).toEqual([100 - FADE_PER_DAY, 0, 0, 0, 0, 0]);
    // Blob 1's own slot for 0 is untouched: only a blob's own morning fades its own slots.
    expect(strengthOf(life, 1, 0)).toBe(100);
  });
});

// A scene on an open ground of its own at the given tick, with every blob asleep until a test sets it going, so that a chat, a
// morning's plan and a visit are the only things that move a blob.
const GROUND: Ground = { width: 64, height: 64, walk: new Uint8Array(64 * 64).fill(1) };
const SHOPS = createShops([{ doorX: 8, doorY: 8, goods: 0xfe, stall: false }]);

function scene(): World {
  const world = createTown(7, 'phone', GROUND, createStandInTownHomes(GROUND, 60), SHOPS);
  world.checks = false;
  world.errands.endTick.fill(NEVER);
  return world;
}

// Two blobs of different households, and two of one household, found by their door tiles.
function pairs(world: World): { friends: [number, number]; family: [number, number] } {
  const doors = world.errands.homeCell;
  const blobs = world.agents.count[0];
  let family: [number, number] | undefined;
  for (let a = 0; a < blobs && family === undefined; a++) {
    const b = Array.from({ length: blobs }, (_, each) => each).find((each) => each !== a && doors[each] === doors[a]);
    if (b !== undefined) family = [a, b];
  }
  const other = Array.from({ length: blobs }, (_, each) => each).find((each) => doors[each] !== doors[0]);
  if (family === undefined || other === undefined) throw new Error('the scene needs a household of two and a second household');
  return { friends: [0, other], family };
}

// Sits the two out on their doorsteps a tile apart on day `day`, lonely, and ticks the chat system until they chat, or 8 ticks.
function chatOnTheDoorstep(world: World, day: number, [a, b]: [number, number]): boolean {
  const { agents, errands } = world;
  world.globals[TICK] = day * TICKS_PER_DAY + EVENING;
  for (const [blob, x] of [[a, 20], [b, 21]]) {
    agents.x[blob] = pointInTileQ8(x, 2_048);
    agents.y[blob] = pointInTileQ8(20, 2_048);
    errands.phase[blob] = PHASE_STAYING;
    errands.activity[blob] = ACTIVITY_DOORSTEP;
    errands.endTick[blob] = day * TICKS_PER_DAY + UNTIL;
    world.life.needs[blob * NEEDS + NEED_COMPANY] = DOORSTEP_NEED;
    world.life.settleTick[blob] = currentTick(world);
    world.life.sociable[blob] = 255;
  }
  const before = world.life.chatUntil[a];
  for (let n = 0; n < 8 && world.life.chatUntil[a] === before; n++) {
    pairChats(world);
    world.globals[TICK] += 1;
  }
  return world.life.chatUntil[a] !== before;
}

// The two wake at 04:10 on `day`, asleep until then, and the walk system runs their morning plan.
function wakeBoth(world: World, day: number, blobs: number[]): void {
  world.globals[TICK] = day * TICKS_PER_DAY + MORNING;
  for (const blob of blobs) {
    world.errands.phase[blob] = PHASE_ASLEEP;
    world.errands.activity[blob] = ACTIVITY_SLEEP;
    world.errands.endTick[blob] = currentTick(world);
  }
  walkStreets(world);
}

describe('friends over the days', () => {
  it('become friends within five days of daily chats, and drift apart once the chats stop', () => {
    const world = scene();
    const [a, b] = pairs(world).friends;
    const strengths: number[] = [];
    const mutual = (): number => Math.min(strengthOf(world.life, a, b), strengthOf(world.life, b, a));

    for (let day = 0; day < 5; day++) {
      wakeBoth(world, day, [a, b]);
      expect(chatOnTheDoorstep(world, day, [a, b]), `day ${day}`).toBe(true);
      strengths.push(mutual());
    }
    // 32, then each morning takes 4 and each chat adds 32: not friends after one chat, friends from the second day.
    expect(strengths).toEqual([32, 60, 88, 116, 144]);
    expect(strengths[0]).toBeLessThan(FRIEND_STRENGTH);
    expect(strengths[1]).toBeGreaterThanOrEqual(FRIEND_STRENGTH);

    // Then no chat: each morning takes 4 off, so they are friends for 24 more mornings and forgotten after 36.
    const drifted: number[] = [];
    for (let morning = 1; morning <= 36; morning++) {
      wakeBoth(world, 5 + morning, [a, b]);
      drifted.push(mutual());
    }
    expect(drifted[0]).toBe(140);
    expect(drifted[23]).toBe(FRIEND_STRENGTH);
    expect(drifted[24]).toBeLessThan(FRIEND_STRENGTH);
    expect(drifted[35]).toBe(0);
    expect(Array.from(world.life.friendId.subarray(a * FRIENDS, (a + 1) * FRIENDS))).toEqual(new Array<number>(FRIENDS).fill(0));
  });

  it('are never made of two blobs of one household, who are family and chat without becoming friends', () => {
    const world = scene();
    const [a, b] = pairs(world).family;
    wakeBoth(world, 0, [a, b]);
    expect(chatOnTheDoorstep(world, 0, [a, b])).toBe(true);

    expect(world.life.chatWith[a]).toBe(b + 1);
    expect([strengthOf(world.life, a, b), strengthOf(world.life, b, a)]).toEqual([0, 0]);
  });
});

describe('the family at home', () => {
  it("eases a blob's company while it stays in with its household, where living alone lets it grow, and keeps that off the hash", () => {
    const world = scene();
    const { life, errands, households } = world;
    const [a, b] = pairs(world).family;
    expect(life.housemates[a]).toBe(households.size[householdOf(households, a)] - 1);
    expect(life.housemates[a]).toBeGreaterThan(0);

    for (const blob of [a, b]) {
      errands.phase[blob] = PHASE_ASLEEP;
      errands.activity[blob] = ACTIVITY_STAY;
      life.needs[blob * NEEDS + NEED_COMPANY] = 40_000;
      life.settleTick[blob] = 0;
    }
    life.housemates[b] = 0;
    // 100 ticks: the family's mode takes 30 a tick off company, and staying in alone adds 25.
    expect([levelAt(life, errands, a, NEED_COMPANY, 100), levelAt(life, errands, b, NEED_COMPANY, 100)]).toEqual([37_000, 42_500]);
    settleNeeds(life, errands, a, 100);
    expect(life.needs[a * NEEDS + NEED_COMPANY]).toBe(37_000);

    // The household's size is an input of the streets, like the home door: outside the hash, inside a checkpoint.
    const hash = stateHash(world);
    life.housemates[a] = 9;
    expect(stateHash(world)).toBe(hash);
    const twin = restoreWorld(7, 'phone', checkpoint(world), GROUND);
    expect(Array.from(twin.life.housemates.subarray(0, 60))).toEqual(Array.from(life.housemates.subarray(0, 60)));
  });
});

// 10:00, early enough that the scene's nearest friend, 26 tiles off and a leg of about 220 ticks through the shop's hub, is a visit that
// fits the day, and the friendship the scene's friends start with.
const VISIT_FROM = 600;
const SCENE_STRENGTH = 100;
const HOST_COMPANY = 60_000;
const VISITOR_COMPANY = 50_000;

function walk(world: World): void {
  walkStreets(world);
  pairChats(world);
  world.globals[TICK] += 1;
}

function cellOf(world: World, blob: number): number {
  return tileOf(world.agents.y[blob]) * world.ground.width + tileOf(world.agents.x[blob]);
}

function centreAtDoor(world: World, blob: number): void {
  const door = world.errands.homeCell[blob];
  world.agents.x[blob] = pointInTileQ8(door % world.ground.width, 2_048);
  world.agents.y[blob] = pointInTileQ8(Math.floor(door / world.ground.width), 2_048);
}

// The blob of another household whose door is nearest the blob's own, so that a visit is a short walk.
function neighbourOf(world: World, blob: number): number {
  const { homeCell } = world.errands;
  const width = world.ground.width;
  const apart = (a: number, b: number): number =>
    Math.abs((homeCell[a] % width) - (homeCell[b] % width)) + Math.abs(Math.floor(homeCell[a] / width) - Math.floor(homeCell[b] / width));
  let best = -1;
  for (let other = 0; other < world.agents.count[0]; other++) {
    if (homeCell[other] !== homeCell[blob] && (best < 0 || apart(blob, other) < apart(blob, best))) best = other;
  }
  return best;
}

type HostAt = 'indoors' | 'doorstep';

// Blob 0 and the nearest blob of another household are friends, the friend at home as the scene opens: indoors, staying in, or out on its
// own doorstep until long after the visit.
function visitScene(hostAt: HostAt): { world: World; visitor: number; host: number } {
  const world = scene();
  const visitor = 0;
  const host = neighbourOf(world, visitor);
  const { errands, life } = world;
  world.globals[TICK] = VISIT_FROM;
  meet(life, visitor, host, SCENE_STRENGTH);
  life.needs[host * NEEDS + NEED_COMPANY] = HOST_COMPANY;
  life.settleTick[host] = VISIT_FROM;
  centreAtDoor(world, host);
  errands.phase[host] = PHASE_ASLEEP;
  errands.activity[host] = ACTIVITY_STAY;
  errands.endTick[host] = NEVER;
  if (hostAt === 'doorstep') {
    sitOnDoorstep(world, host, VISIT_FROM, MAX_VISIT_TICKS);
    errands.endTick[host] = VISIT_FROM + 400;
  }
  return { world, visitor, host };
}

// Frees the visitor at home, lonely and sociable, at each tick from `from` to `to` until its choice is a visit, and returns the tick, or -1.
function chooseVisit(world: World, blob: number, from: number, to: number): number {
  const { errands, life } = world;
  for (let at = from; at < to; at++) {
    world.globals[TICK] = at;
    const held = life.seat[blob] - 1;
    if (held >= 0) {
      releaseCell(life, held);
      life.seat[blob] = 0;
    }
    centreAtDoor(world, blob);
    life.needs[blob * NEEDS + NEED_COMPANY] = VISITOR_COMPANY;
    life.settleTick[blob] = at;
    life.sociable[blob] = 255;
    life.dueCount[0] = 0;
    parkFree(world, blob, at);
    decideLives(world);
    if (errands.activity[blob] === ACTIVITY_VISIT) return at;
  }
  return -1;
}

// Ticks the scene until the visitor is at the friend's door, indoors or standing there, and returns the tick it arrived on and the
// host's company as of that tick, before the arrival wrote the host's row.
function untilArrival(world: World, visitor: number, host: number): { tick: number; hostCompany: number } {
  const { errands, life } = world;
  for (let n = 0; n < 1_000; n++) {
    const tick = currentTick(world);
    const hostCompany = levelAt(life, errands, host, NEED_COMPANY, tick);
    walk(world);
    if (errands.phase[visitor] === PHASE_ASLEEP || errands.phase[visitor] === PHASE_STAYING) return { tick, hostCompany };
  }
  throw new Error('the visitor never reached its friend');
}

function untilHome(world: World, blob: number): void {
  const { errands } = world;
  for (let n = 0; n < 1_000; n++) {
    if (errands.phase[blob] === PHASE_ASLEEP && errands.activity[blob] === ACTIVITY_STAY) return;
    walk(world);
  }
  throw new Error('the visitor never got home');
}

function wordOf(world: World, blob: number): number {
  const view = takeView(createSnapshotPool(world.agents.capacity));
  if (view === null) throw new Error('a new snapshot pool has no free view');
  writeSnapshot(world, view);
  return view[3 * blob + 2];
}

describe('a visit to a friend', () => {
  it.each(['indoors', 'doorstep'] as const)('ends indoors at a friend who is %s, easing both and growing the friendship, and walks home', (hostAt) => {
    const { world, visitor: a, host: b } = visitScene(hostAt);
    const { errands, life } = world;
    expect(chooseVisit(world, a, VISIT_FROM, VISIT_FROM + 50)).not.toBe(-1);
    expect(life.host[a]).toBe(b + 1);
    expect([errands.phase[a], errands.activity[a]]).toEqual([PHASE_LEAVING, ACTIVITY_VISIT]);
    const { tick: arrival, hostCompany } = untilArrival(world, a, b);

    // Indoors at the friend's door for a keyed 60 to 120 ticks, the host in with it, staying in at least as long.
    const length = errands.endTick[a] - arrival;
    expect([errands.phase[a], errands.activity[a], cellOf(world, a)]).toEqual([PHASE_ASLEEP, ACTIVITY_VISIT, errands.homeCell[b]]);
    expect(length).toBeGreaterThanOrEqual(MIN_VISIT_TICKS);
    expect(length).toBeLessThanOrEqual(MAX_VISIT_TICKS);
    expect([errands.phase[b], errands.activity[b], life.seat[b]]).toEqual([PHASE_ASLEEP, ACTIVITY_STAY, 0]);
    expect(errands.endTick[b]).toBeGreaterThanOrEqual(errands.endTick[a]);
    expect(life.holds.reduce((sum, held) => sum + held, 0)).toBe(0);

    // Both eased by the same company over the visit: the host's in one lump now, the visitor's as its mode takes it off by the end.
    const eased = length * -NEED_RATES[MODE_VISIT * NEEDS + NEED_COMPANY];
    expect(life.needs[b * NEEDS + NEED_COMPANY]).toBe(hostCompany - eased);
    expect([strengthOf(life, a, b), strengthOf(life, b, a)]).toEqual([SCENE_STRENGTH + VISIT_STRENGTH, SCENE_STRENGTH + VISIT_STRENGTH]);
    const visitorCompany = life.needs[a * NEEDS + NEED_COMPANY];
    while (currentTick(world) <= arrival + length) walk(world);
    expect([errands.phase[a], life.host[a]]).toEqual([PHASE_COMING, 0]);
    expect(life.needs[a * NEEDS + NEED_COMPANY]).toBe(visitorCompany - eased);

    // Then it walks home along the way it came and is free there.
    untilHome(world, a);
    expect(cellOf(world, a)).toBe(errands.homeCell[a]);
  });

  it('turns back from an empty house under the question bubble, and leaves the friendship and the host as they were', () => {
    const { world, visitor: a, host: b } = visitScene('indoors');
    const { errands, life } = world;
    expect(chooseVisit(world, a, VISIT_FROM, VISIT_FROM + 50)).not.toBe(-1);
    // The friend was in when the visitor set off, and has gone to the plaza by the time it arrives.
    errands.phase[b] = PHASE_STAYING;
    errands.activity[b] = ACTIVITY_PLAZA;
    const hostRow = [life.settleTick[b], ...life.needs.subarray(b * NEEDS, (b + 1) * NEEDS)];
    const { tick: arrival } = untilArrival(world, a, b);

    // It stands at the door, outside, for a moment under the question, and the host's row has not been written.
    const word = wordOf(world, a);
    expect([errands.phase[a], errands.activity[a], cellOf(world, a)]).toEqual([PHASE_STAYING, ACTIVITY_VISIT, errands.homeCell[b]]);
    expect(errands.endTick[a] - arrival).toBe(CALL_TICKS);
    expect([emoteOf(word), indoorsOf(word), facingOf(word)]).toEqual([EMOTE_QUESTION, 0, FACING_UP]);
    expect([life.settleTick[b], ...life.needs.subarray(b * NEEDS, (b + 1) * NEEDS)]).toEqual(hostRow);
    expect([strengthOf(life, a, b), strengthOf(life, b, a)]).toEqual([SCENE_STRENGTH, SCENE_STRENGTH]);

    // Then it turns back, the whole way home, with nothing eased.
    while (currentTick(world) <= arrival + CALL_TICKS) walk(world);
    expect([errands.phase[a], life.host[a]]).toEqual([PHASE_COMING, 0]);
    untilHome(world, a);
    expect(cellOf(world, a)).toBe(errands.homeCell[a]);
    expect(life.needs[a * NEEDS + NEED_COMPANY]).toBeGreaterThanOrEqual(VISITOR_COMPANY);
  });

  it('is not chosen while no friend is in, or when it cannot be walked, stayed 60 ticks and walked home by 21:30', () => {
    const { world, visitor: a, host: b } = visitScene('indoors');
    // A friend not at home is not drawn, however lonely the visitor is.
    world.errands.activity[b] = ACTIVITY_SLEEP;
    expect(chooseVisit(world, a, VISIT_FROM, VISIT_FROM + 50)).toBe(-1);
    world.errands.activity[b] = ACTIVITY_STAY;
    expect(chooseVisit(world, a, VISIT_FROM, VISIT_FROM + 50)).not.toBe(-1);

    // From 21:00 the half hour left is under the 60 ticks of the least visit, with the way there and back.
    expect(chooseVisit(world, a, 1_250, 1_290)).toBe(-1);
  });
});

const town: MapV1 = parseMap(new Uint8Array(readFileSync(townFile)).buffer);

// Highcourt as the worker builds it, with its premises, plaza, greens and water edges.
function highcourt(seed = 42): World {
  const homes = createHomes(town.entities.filter((entity) => entity.kind === ENTITY_HOME));
  const world = createTown(seed, 'phone', town, homes, createShops([...premisesOf(town), ...leisureOf(town)]));
  world.checks = false;
  return world;
}

// What a week of Highcourt's visits came to: how many set out, were made, were turned back, and the faults found, which are a guest
// who was no friend of its host, a host who was not indoors at home, a guest not at its host's door, and a blob not in bed at 23:00.
interface Week {
  started: number;
  made: number;
  turned: number;
  notFriends: number;
  hostOut: number;
  wrongDoor: number;
  outAtNight: number;
}

function noteGuest(world: World, blob: number, week: Week): void {
  const { errands, life } = world;
  const host = life.host[blob] - 1;
  week.made++;
  if (strengthOf(life, blob, host) < FRIEND_STRENGTH) week.notFriends++;
  if (errands.phase[host] !== PHASE_ASLEEP || errands.activity[host] !== ACTIVITY_STAY) week.hostOut++;
  if (cellOf(world, blob) !== errands.homeCell[host]) week.wrongDoor++;
}

// A blob that has just come into a state of a visit: it set out, it stands at an empty house's door, or it is indoors with its host.
function noteVisit(world: World, blob: number, week: Week): void {
  const phase = world.errands.phase[blob];
  if (phase === PHASE_LEAVING) week.started++;
  else if (phase === PHASE_STAYING) week.turned++;
  else if (phase === PHASE_ASLEEP) noteGuest(world, blob, week);
}

function blobsOutOfBed(world: World): number {
  const { errands } = world;
  let out = 0;
  for (let blob = 0; blob < world.agents.count[0]; blob++) {
    if (errands.phase[blob] !== PHASE_ASLEEP || errands.activity[blob] !== ACTIVITY_SLEEP) out++;
  }
  return out;
}

function watchWeek(world: World): Week {
  const { errands } = world;
  const blobs = world.agents.count[0];
  const was = new Uint16Array(blobs);
  const week: Week = { started: 0, made: 0, turned: 0, notFriends: 0, hostOut: 0, wrongDoor: 0, outAtNight: 0 };
  while (currentTick(world) < 7 * TICKS_PER_DAY) {
    step(world);
    for (let blob = 0; blob < blobs; blob++) {
      const state = (errands.phase[blob] << 8) | errands.activity[blob];
      if (state === was[blob]) continue;
      was[blob] = state;
      if (errands.activity[blob] === ACTIVITY_VISIT) noteVisit(world, blob, week);
    }
    if ((currentTick(world) - 1) % TICKS_PER_DAY === 1_380) week.outAtNight += blobsOutOfBed(world);
  }
  return week;
}

function blobsWithAFriend(world: World): number {
  let withFriend = 0;
  for (let blob = 0; blob < world.agents.count[0]; blob++) {
    const strengths = world.life.friendStrength.subarray(blob * FRIENDS, (blob + 1) * FRIENDS);
    if (strengths.some((strength) => strength >= FRIEND_STRENGTH)) withFriend++;
  }
  return withFriend;
}

describe("Highcourt's first week", { timeout: 120_000 }, () => {
  it("has visits to friends that end indoors at the friend's door, a few turned back, and nobody out at 23:00", () => {
    const world = highcourt();
    const week = watchWeek(world);
    const withFriend = blobsWithAFriend(world);

    console.info(
      `Highcourt over 7 days (seed 42): ${week.started} visits set out, ${week.made} made, ${week.turned} turned back; ` +
        `${withFriend} of ${world.agents.count[0]} blobs have a friend at the end`,
    );
    expect(week.made).toBeGreaterThan(50);
    expect(week.turned).toBeLessThan(week.made / 4);
    // Every visit that set out has ended in one of the two, since nobody is out at midnight.
    expect(week.started).toBe(week.made + week.turned);
    expect([week.notFriends, week.hostOut, week.wrongDoor, week.outAtNight]).toEqual([0, 0, 0, 0]);
    expect(withFriend).toBeGreaterThan(100);
  });

  it('replays from a checkpoint taken while a visitor is indoors with its friend', () => {
    const live = highcourt();
    const { errands } = live;
    const visiting = (): boolean => {
      for (let blob = 0; blob < live.agents.count[0]; blob++) {
        if (errands.phase[blob] === PHASE_ASLEEP && errands.activity[blob] === ACTIVITY_VISIT) return true;
      }
      return false;
    };
    while (!visiting()) step(live);
    const saved = checkpoint(live);
    const hashAtCheckpoint = stateHash(live);

    while (currentTick(live) < 2 * TICKS_PER_DAY) step(live);
    const twin = restoreWorld(42, 'phone', saved, town);
    twin.checks = false;
    expect(stateHash(twin)).toBe(hashAtCheckpoint);
    while (currentTick(twin) < 2 * TICKS_PER_DAY) step(twin);

    expect(stateHash(twin)).toBe(stateHash(live));
    expect(stateHash(live)).not.toBe(hashAtCheckpoint);
  });
});
