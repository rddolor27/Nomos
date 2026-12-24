import { isFestivalToday } from '@nomos/sim-culture';
import { describe, expect, it } from 'vitest';
import { countFestivalShoppers } from '../src/consumption/stand-in.ts';
import { CUSTOM_FESTIVAL, getCustom } from '../src/agents/store.ts';
import { createWorld, type World } from '../src/world/world.ts';

function countShoppersByHand(world: World, day: number): number {
  const { count, customs } = world.agents;
  let shoppers = 0;
  for (let i = 0; i < count[0]; i++) {
    const uid = world.cultureUid[getCustom(customs[i], CUSTOM_FESTIVAL)];
    if (isFestivalToday(world.seed, uid, day)) shoppers++;
  }
  return shoppers;
}

describe('the consumption stand-in', () => {
  it('counts festival shoppers by uid', () => {
    const world = createWorld(42, 'phone');
    expect([...world.cultureUid]).toEqual([1, 2, 3, 4, 0, 0, 0, 0]);
    // Seed 42 holds no festival on day 3, and uids 1, 3 and 4 hold one on day 27 (tools/worldgen/rng.py).
    expect(countFestivalShoppers(world, 3)).toBe(countShoppersByHand(world, 3));
    expect(countFestivalShoppers(world, 27)).toBe(countShoppersByHand(world, 27));
    expect([countFestivalShoppers(world, 3), countFestivalShoppers(world, 27)]).toEqual([0, 7_460]);
  });
});
