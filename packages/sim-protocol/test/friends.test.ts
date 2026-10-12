import {
  ACTIVITY_DOORSTEP,
  ACTIVITY_SLEEP,
  CHAT_STRENGTH,
  FADE_PER_DAY,
  FRIENDS,
  FRIEND_STRENGTH,
  NEEDS,
  NEED_COMPANY,
  PHASE_ASLEEP,
  PHASE_STAYING,
  STRENGTH_MAX,
  TICK,
  createLife,
  createShops,
  createStandInTownHomes,
  createTown,
  currentTick,
  fadeFriends,
  meet,
  pairChats,
  pointInTileQ8,
  reserveArena,
  strengthOf,
  walkStreets,
  type Ground,
  type Life,
  type World,
} from '@nomos/sim-core';
import { describe, expect, it } from 'vitest';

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

// A scene on an open ground of its own at the given tick, with every blob asleep until a test sets it going, so that a chat and a
// morning's plan are the only things that move a blob.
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
