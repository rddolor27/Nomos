import { ACTION_WALK } from '../agents/actions.ts';
import { CITY } from '../economy/city.ts';
import { TIER_AGENTS, TIER_MEMORY_BYTES, type Tier } from '../memory/tiers.ts';
import { setHeading } from '../movement/walk.ts';
import { draw2, draw3 } from '../random/draw.ts';
import { SPAWN_DRAW } from '../random/streams.ts';
import { createStreets } from '../street/open.ts';
import { NO_SHOPS, type Shops } from '../street/shops.ts';
import type { Ground } from '../world/ground.ts';
import { TOWN, WALK_START_MASK, readCurrentTick, layoutWorld, type World } from '../world/world.ts';
import { countBeds, createStandInTownHomes, fitHouseholds, findLargestHome, type Homes } from './homes.ts';
import { fillTownRecord } from './record.ts';
import { spawnFromLedger } from './spawn.ts';

const SETTLEMENT = 0;
const DAY = 0;
// SPAWN_DRAW purpose after spawn.ts's 1-12.
const WALK_START = 13;

// The layout holds the tier's whole count, so no offset moves. With shops a town has streets; without, it wanders.
export function createTown(seed: number, tier: Tier, ground: Ground, homes: Homes, shops: Shops = NO_SHOPS): World {
  const world = layoutWorld(seed, tier, TIER_AGENTS[tier], TIER_MEMORY_BYTES[tier], ground);
  spawnTown(world, homes, shops);
  return world;
}

// For ?tier=, bench and tests, where no map draws houses.
export function createStandInTown(seed: number, tier: Tier, ground: Ground, people: number): World {
  return createTown(seed, tier, ground, createStandInTownHomes(ground, people));
}

// One blob a bed, up to the agent rows, from CITY's record at settlement 0 on day 0. The world must be at tick 0, since
// only a month's first day makes the consumption plans.
export function spawnTown(world: World, homes: Homes, shops: Shops = NO_SHOPS): void {
  const tick = readCurrentTick(world);
  if (tick !== 0) throw new RangeError(`a town spawns at tick 0, and this world is at tick ${tick}`);
  fillFirstRecord(world, homes, world.recordRow);
  seatTown(world, world.recordRow, homes, SETTLEMENT, DAY, shops);
  world.globals[TOWN] = 1;
  world.focus[0] = SETTLEMENT;
}

export function fillFirstRecord(world: World, homes: Homes, out: Float64Array): void {
  fillTownRecord(Math.min(countBeds(homes), world.agents.capacity), findLargestHome(homes), out);
}

// Spawns a record at `place` on `day`, trimmed to the households that fit under this key, then opens the streets, or
// starts three in four blobs walking if there are none.
export function seatTown(
  world: World,
  record: Float64Array,
  homes: Homes,
  place: number,
  day: number,
  shops: Shops = NO_SHOPS,
): void {
  const key = draw2(world.seed, SPAWN_DRAW, place, day);
  fitHouseholds(record, homes, world.seed, key);
  spawnFromLedger(world, record, homes, CITY, place, day);
  if (shops.premises > 0) createStreets(world, shops, homes);
  else startWalking(world, key);
}

// As populate does, so the first frame shows movement.
function startWalking(world: World, key: number): void {
  const { agents, seed } = world;
  for (let p = 0; p < agents.count[0]; p++) {
    const start = draw3(seed, SPAWN_DRAW, key, p, WALK_START);
    if ((start & WALK_START_MASK) === 0) continue;
    agents.action[p] = ACTION_WALK;
    setHeading(agents, p, start >>> 24);
  }
}
