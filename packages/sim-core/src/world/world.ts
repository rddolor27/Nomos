import { ACTION_WALK } from '../agents/actions.ts';
import { Blob } from '../agents/blob.ts';
import { createClaims, type Claims } from '../money/claims.ts';
import { drawKeyedBelow, draw2 } from '../random/draw.ts';
import { openCells, computePointInTileQ8, standInGround, type Ground } from './ground.ts';
import { createInputLog, type InputLog } from './inputs.ts';
import { createLedger, issue, getWalletAccount, type Ledger } from '../money/ledger.ts';
import { reserveArena, take, type Arena } from '../memory/arena.ts';
import { MAX_CULTURES, addAgent, createAgentStore, type AgentStore } from '../agents/store.ts';
import { createFirmStore, type FirmStore } from '../firms/store.ts';
import { createGoodsStore, type GoodsStore } from '../goods/store.ts';
import { createHouseholdStore, type HouseholdStore } from '../households/store.ts';
import { createEconomyScratch, type EconomyScratch } from '../economy/scratch.ts';
import { SPAWN, STRIDE } from '../random/streams.ts';
import { STRIDE_DAYS, createStride, type Stride } from '../day/stride.ts';
import { TIER_AGENTS, TIER_FIRMS, TIER_MEMORY_BYTES, type Tier } from '../memory/tiers.ts';
import { setHeading } from '../movement/walk.ts';
import { createHomes, type Homes } from '../spawn/homes.ts';
import { LEDGER_FIELDS } from '../spawn/record.ts';
import { createLife, type Life } from '../life/store.ts';
import { createErrands, type Errands } from '../street/errands.ts';
import { FIELD_BYTES } from '../street/fields.ts';
import { NO_SHOPS, type Shops } from '../street/shops.ts';

export const TICK = 0;
export const RECORD_FRONT = 1;
export const DAY_AGENTS = 2;
export const DAY_HOUSEHOLDS = 3;
// 1 for a town, which runs CITY's economy (M2.2b).
export const TOWN = 4;
// Summed at the boundary, spent on the day's first tick; only the boundary writes it (M2.2b).
export const DAY_LAYOFFS = 5;
// 1 for seven goods and food; the hash mixes the goods store only then (M2.4).
export const GOODS = 6;
// 1 for a town with premises, whose errand store the hash mixes (M2.7).
export const STREETS = 7;
const GLOBAL_SLOTS = 8;

// Double-buffered: day slices fold into the back half and the last flips globals[RECORD_FRONT], so a reader sees a whole day.
export const RECORD_DAY = 0;
export const RECORD_POPULATION = 1;
export const RECORD_WALKING = 2;
export const RECORD_FIELDS = 3;

// Stand-ins until later milestones supply settlements, cultures, loans and money.
const SETTLEMENTS = 8;
export const STAND_IN_CULTURES = 4;
const LOAN_CAPACITY = 4_096;
export const OPENING_CENTS = 100_000;
// No settlement watched, or no town request pending.
export const NO_PLACE = -1;
// Settlements with a ledger row (M2.2c Ruling 3). 400 large worlds hold at most 269, the goldens 58; 512 rows take 56 KiB.
export const MAX_TOWNS = 512;
// Three in four spawn walking, the share walking settles at (wander.ts).
export const WALK_START_MASK = 3;

// The focus slot for the place the next boundary switches to.
export const FOCUS_PENDING = 1;

// What attachTown fills and switchTown spends (M2.2c). Inputs: the hash skips them, checkpoints don't carry them, and a
// replay rebuilds them from the seed.
export interface TownRequest {
  place: number;
  ground: Ground;
  homes: Homes;
  shops: Shops;
}

export interface World {
  readonly seed: number;
  readonly tier: Tier;
  readonly arena: Arena;
  readonly globals: Int32Array;
  readonly agents: AgentStore;
  readonly firms: FirmStore;
  readonly households: HouseholdStore;
  readonly goods: GoodsStore;
  readonly economyScratch: EconomyScratch;
  readonly cash: Ledger;
  readonly blob: Blob;
  readonly claims: Claims;
  readonly record: Int32Array;
  readonly stride: Stride;
  readonly inputs: InputLog;
  // c + 1 per culture, 0 unused. Culture draws key on these stable uids, never the index (R8).
  readonly cultureUid: Uint8Array;
  // focus[0] is the watched settlement or -1; only switchTown changes a live town. Switching folds it into its ledger row, so
  // visit order shapes history (R4) and the hash covers it. focus[FOCUS_PENDING] is checkpointed but not hashed.
  readonly focus: Int32Array;
  // A ledger row per settlement plus a scratch row (M2.2c Ruling 3); no people means unvisited. At the arena's end.
  readonly townRecords: Float64Array;
  readonly recordRow: Float64Array;
  // Flow fields of the live town (M2.7), derived from ground and doors so the hash skips them, though checkpoints copy them.
  // Only a tier's own layout holds them; buildFields throws for smaller ones.
  readonly fields: Uint8Array;
  // Hashed only while globals[STREETS] is 1.
  readonly errands: Errands;
  // Last in the arena; hashed after the errands, only while globals[STREETS] is 1 (M3.2).
  readonly life: Life;
  // The arena runs a town fills, emptied by switchTown in two fills.
  readonly agentBytes: Uint8Array;
  readonly economyBytes: Uint8Array;
  readonly request: TownRequest;
  // switchTown replaces it.
  ground: Ground;
  checks: boolean;
}

// The layout holds the tier's whole count, so town size moves no offset and a checkpoint restores at any size.
export function createWorld(seed: number, tier: Tier, ground?: Ground, agents: number = TIER_AGENTS[tier]): World {
  const world = layoutWorld(seed, tier, TIER_AGENTS[tier], TIER_MEMORY_BYTES[tier], ground);
  populate(world, agents);
  return world;
}

// No take is caught: a world that does not fit is dropped whole.
export function layoutWorld(
  seed: number,
  tier: Tier,
  agents: number,
  memoryBytes: number,
  ground: Ground = standInGround(),
): World {
  // A short walk array would read as open past its end.
  if (ground.walk.length !== ground.width * ground.height) {
    throw new RangeError(`a ${ground.width} x ${ground.height} ground needs ${ground.width * ground.height} walk cells`);
  }
  const arena = reserveArena(memoryBytes);
  const globals = take(arena, Int32Array, GLOBAL_SLOTS, true);
  const agentsFrom = arena.top;
  const store = createAgentStore(arena, agents);
  const agentBytes = createLayoutBytes(arena, agentsFrom);
  const cash = createLedger(arena, SETTLEMENTS, agents, TIER_FIRMS[tier]);
  const blob = new Blob(store, cash);
  const claims = createClaims(arena, cash, LOAN_CAPACITY);
  const record = take(arena, Int32Array, 2 * RECORD_FIELDS, true);
  const stride = createStride(arena, agents, STRIDE_DAYS, STRIDE);
  const inputs = createInputLog(arena);
  const cultureUid = take(arena, Uint8Array, MAX_CULTURES, true);
  // The second slot fits the 8 bytes the first pads to, so no offset moves.
  const focus = take(arena, Int32Array, 2, false);
  focus.fill(NO_PLACE);
  const economyFrom = arena.top;
  const firms = createFirmStore(arena, TIER_FIRMS[tier]);
  const economyScratch = createEconomyScratch(arena, agents, TIER_FIRMS[tier]);
  const households = createHouseholdStore(arena, agents);
  const goods = createGoodsStore(arena, TIER_FIRMS[tier]);
  const economyBytes = createLayoutBytes(arena, economyFrom);
  const townRecords = take(arena, Float64Array, MAX_TOWNS * LEDGER_FIELDS, false);
  const recordRow = take(arena, Float64Array, LEDGER_FIELDS, false);
  const fields = take(arena, Uint8Array, agents === TIER_AGENTS[tier] ? FIELD_BYTES : 0, false);
  const errands = createErrands(arena, agents, TIER_FIRMS[tier]);
  const life = createLife(arena, agents);
  const world: World = {
    seed,
    tier,
    arena,
    globals,
    agents: store,
    firms,
    households,
    goods,
    economyScratch,
    cash,
    blob,
    claims,
    record,
    stride,
    inputs,
    cultureUid,
    focus,
    townRecords,
    recordRow,
    fields,
    errands,
    life,
    agentBytes,
    economyBytes,
    request: { place: NO_PLACE, ground, homes: createHomes([]), shops: NO_SHOPS },
    ground,
    checks: true,
  };
  for (let c = 0; c < STAND_IN_CULTURES; c++) cultureUid[c] = c + 1;
  // Nothing is committed before the first day's last slice.
  record[findFrontRecordOffset(world) + RECORD_DAY] = -1;
  return world;
}

function createLayoutBytes(arena: Arena, from: number): Uint8Array {
  return new Uint8Array(arena.memory.buffer, from, arena.top - from);
}

export function populate(world: World, people: number = world.agents.capacity): void {
  const seed = world.seed;
  const agents = world.agents;
  if (!Number.isInteger(people) || people < 1 || people > agents.capacity) {
    throw new RangeError(`a ${world.tier} world holds 1 to ${agents.capacity} agents, not ${people}`);
  }
  const width = world.ground.width;
  const open = openCells(world.ground);
  if (open.length === 0) throw new RangeError('the ground has no walkable cell to spawn on');
  for (let id = 0; id < people; id++) {
    const slot = addAgent(agents, seed, id, STAND_IN_CULTURES, 0);
    issue(world.cash, getWalletAccount(world.cash, slot), OPENING_CENTS);
    const cell = open[drawKeyedBelow(open.length, seed, SPAWN, id, 0)];
    const spot = draw2(seed, SPAWN, id, 1);
    agents.x[slot] = computePointInTileQ8(cell % width, spot);
    agents.y[slot] = computePointInTileQ8(Math.floor(cell / width), spot >>> 12);
    const start = draw2(seed, SPAWN, id, 2);
    if ((start & WALK_START_MASK) !== 0) {
      agents.action[slot] = ACTION_WALK;
      setHeading(agents, slot, start >>> 24);
    }
  }
}

export function readCurrentTick(world: World): number {
  return world.globals[TICK];
}

export function readCommittedField(world: World, field: number): number {
  return world.record[findFrontRecordOffset(world) + field];
}

function findFrontRecordOffset(world: World): number {
  return world.globals[RECORD_FRONT] * RECORD_FIELDS;
}
