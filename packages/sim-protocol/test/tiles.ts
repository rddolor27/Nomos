import { toTile, type World } from '@nomos/sim-core';

export function tileIndexOf(world: World, blob: number): number {
  return toTile(world.agents.y[blob]) * world.ground.width + toTile(world.agents.x[blob]);
}
