import { step } from '../src/step/step.ts';
import { readCurrentTick, type World } from '../src/world/world.ts';

export function run(world: World, toTick: number): World {
  while (readCurrentTick(world) < toTick) step(world);
  return world;
}
