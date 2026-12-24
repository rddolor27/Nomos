import { ACTION_WALK } from '../agents/actions.ts';
import { getDay } from '../time/calendar.ts';
import type { Tier } from '../memory/tiers.ts';
import {
  DAY_AGENTS,
  DAY_HOUSEHOLDS,
  RECORD_DAY,
  RECORD_FIELDS,
  RECORD_FRONT,
  RECORD_POPULATION,
  RECORD_WALKING,
  TICK,
  type World,
} from '../world/world.ts';

export type SpoilageRule = 'accept-lateness' | 'households-first' | 'skip-expired' | 'one-pass-at-10k';

// OWNER DECISION: R6 conflict (e), skip-expired (8 October 2026); M2's meals will skip an expired head lot.
export const SPOILAGE_RULE: SpoilageRule = 'skip-expired';

export const SLICE = 1024;
export const KIND_AGENTS = 0;
export const KIND_HOUSEHOLDS = 1;

// Reused by every call, so runDaySlice allocates nothing.
const range = new Int32Array(3);

export function countDaySlices(agents: number, households: number, rule: SpoilageRule, tier: Tier): number {
  const onePass = isOnePass(rule, tier);
  return countSlices(agents, onePass) + countSlices(households, onePass);
}

// A pure function of its inputs, so every device and every worker count runs the same schedule.
export function fillDaySlice(
  k: number,
  agents: number,
  households: number,
  rule: SpoilageRule,
  tier: Tier,
  out: Int32Array,
): void {
  const onePass = isOnePass(rule, tier);
  if (rule === 'households-first' || onePass) {
    pickSlice(k, KIND_HOUSEHOLDS, households, KIND_AGENTS, agents, onePass, out);
  } else {
    pickSlice(k, KIND_AGENTS, agents, KIND_HOUSEHOLDS, households, onePass, out);
  }
}

// runDayBoundary opens the window: the day's counts stay fixed until its last slice, and the back record starts empty.
export function openDayWindow(world: World): void {
  const globals = world.globals;
  globals[DAY_AGENTS] = world.agents.count[0];
  globals[DAY_HOUSEHOLDS] = 0; // households arrive in M2
  const back = findBackRecordOffset(world);
  world.record.fill(0, back, back + RECORD_FIELDS);
}

export function runDaySlice(world: World, k: number): void {
  const agents = world.globals[DAY_AGENTS];
  const households = world.globals[DAY_HOUSEHOLDS];
  fillDaySlice(k, agents, households, SPOILAGE_RULE, world.tier, range);
  if (range[0] === KIND_AGENTS) foldAgents(world, range[1], range[2]);
  if (k === countDaySlices(agents, households, SPOILAGE_RULE, world.tier) - 1) commitRecord(world);
}

// R6's 10k case: one pass per kind on the phone tier, which R6 measured at 1.19 ms, past M0.6's 0.35 ms slice gate.
function isOnePass(rule: SpoilageRule, tier: Tier): boolean {
  return rule === 'one-pass-at-10k' && tier === 'phone';
}

// A kind with no entities gets no slice.
function countSlices(count: number, onePass: boolean): number {
  if (onePass) return count > 0 ? 1 : 0;
  return Math.floor((count + SLICE - 1) / SLICE);
}

function pickSlice(
  k: number,
  firstKind: number,
  firstCount: number,
  secondKind: number,
  secondCount: number,
  onePass: boolean,
  out: Int32Array,
): void {
  const firstSlices = countSlices(firstCount, onePass);
  if (k < firstSlices) writeSlice(firstKind, firstCount, k, onePass, out);
  else writeSlice(secondKind, secondCount, k - firstSlices, onePass, out);
}

function writeSlice(kind: number, count: number, j: number, onePass: boolean, out: Int32Array): void {
  const size = onePass ? count : SLICE;
  out[0] = kind;
  out[1] = j * size;
  out[2] = Math.min(count, (j + 1) * size);
}

function foldAgents(world: World, from: number, to: number): void {
  const action = world.agents.action;
  let walking = 0;
  for (let i = from; i < to; i++) {
    if (action[i] === ACTION_WALK) walking++;
  }
  const back = findBackRecordOffset(world);
  world.record[back + RECORD_POPULATION] += to - from;
  world.record[back + RECORD_WALKING] += walking;
}

function commitRecord(world: World): void {
  world.record[findBackRecordOffset(world) + RECORD_DAY] = getDay(world.globals[TICK]);
  world.globals[RECORD_FRONT] = 1 - world.globals[RECORD_FRONT];
}

function findBackRecordOffset(world: World): number {
  return (1 - world.globals[RECORD_FRONT]) * RECORD_FIELDS;
}
