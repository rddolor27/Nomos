import { runDayBoundary, requestTown } from '../day/day.ts';
import { SPOILAGE_RULE, countDaySlices, runDaySlice } from '../day/slices.ts';
import { CITY } from '../economy/city.ts';
import { runEconomyDay } from '../economy/economy.ts';
import { createStandInTownHomes } from '../spawn/homes.ts';
import { spawnTown } from '../spawn/town.ts';
import { step } from './step.ts';
import { DAY_AGENTS, DAY_HOUSEHOLDS, layoutWorld } from '../world/world.ts';

export const WARM_AGENTS = 1024;
export const WARM_MEMORY_BYTES = 1_048_576;
export const WARM_DAYS = 40;
export const WARM_TICKS = 2000;
// Lands at day 1's boundary, as a player's request does, and leaves the new town 540 ticks to run.
export const WARM_SWITCH_TICK = 100;
export const WARM_SWITCH_PLACE = 1;
// Not 0: seed 0's first mix is under 2^31, so V8 compiles the keyed draw for small integers and deoptimizes when a larger
// first mix arrives, as half the seeds give. Seed 1's is 2767685996.
export const WARM_SEED = 1;

// Day code runs once every 144 s at 1x, so compiling it on a throwaway town roughly halves the first day's cost at 100k (R6
// integration-cost §2). 40 days cover a month's start and end, and the switch in the last 2,000 ticks compiles the fold,
// the empty and the spawn.
export function warmUp(): void {
  const world = layoutWorld(WARM_SEED, 'phone', WARM_AGENTS, WARM_MEMORY_BYTES);
  const homes = createStandInTownHomes(world.ground, WARM_AGENTS);
  spawnTown(world, homes);
  // Production workers skip the ledger check, so the warm-up does too, and its cost stays flat as wallets grow.
  world.checks = false;
  for (let day = 0; day < WARM_DAYS; day++) {
    runDayBoundary(world);
    const slices = countDaySlices(world.globals[DAY_AGENTS], world.globals[DAY_HOUSEHOLDS], SPOILAGE_RULE, world.tier);
    for (let k = 0; k < slices; k++) runDaySlice(world, k);
    runEconomyDay(world, CITY, day);
  }
  for (let tick = 0; tick < WARM_TICKS; tick++) {
    if (tick === WARM_SWITCH_TICK) requestTown(world, WARM_SWITCH_PLACE, world.ground, homes);
    step(world);
  }
}
