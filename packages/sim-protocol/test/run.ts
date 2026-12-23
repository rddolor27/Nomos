import { TICK, readCurrentTick, pairChats, step, walkStreets, type World } from '@nomos/sim-core';

export function runTo(world: World, tick: number): void {
  while (readCurrentTick(world) < tick) step(world);
}

// The street and chat systems alone, for a scene set up by hand.
export function tickStreets(world: World): void {
  walkStreets(world);
  pairChats(world);
  world.globals[TICK] += 1;
}
