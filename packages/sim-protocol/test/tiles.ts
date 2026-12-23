import { tileOf, type World } from '@nomos/sim-core';

export function tileIndexOf(world: World, blob: number): number {
  return tileOf(world.agents.y[blob]) * world.ground.width + tileOf(world.agents.x[blob]);
}
