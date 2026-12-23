import { LENGNICK, type EconomyParams } from '../src/economy/params.ts';
import { startEconomy } from '../src/economy/start.ts';
import { createWorld, type World } from '../src/world/world.ts';

export function createStartedWorld(seed: number, params: EconomyParams = LENGNICK): World {
  const world = createWorld(seed, 'phone', undefined, params.households);
  startEconomy(world, params);
  return world;
}
