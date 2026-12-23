import { createStandInTown } from '../src/spawn/town.ts';
import { standInGround } from '../src/world/ground.ts';
import type { World } from '../src/world/world.ts';

export function buildStandInTown(): World {
  return createStandInTown(42, 'phone', standInGround(), 1_000);
}
