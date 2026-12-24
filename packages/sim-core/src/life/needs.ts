import { ACTIVITY_VISIT, FIRST_WALKING, PHASE_LEAVING, PHASE_STAYING, type Errands } from '../street/errands.ts';
import { NEEDS, NEED_HUNGER, type Life } from './store.ts';
import {
  MEAL_RELIEF,
  MODE_BED,
  MODE_BUSY,
  MODE_DOORSTEP,
  MODE_FAMILY,
  MODE_GREEN,
  MODE_HOME,
  MODE_PLAZA,
  MODE_TRAVEL,
  MODE_VISIT,
  NEED_RATES,
} from './table.ts';

// M3.2 Ruling 1: a need settles only on a mode change, as level + rate x ticks, clamped to Uint16. So whatever changes
// a blob's mode must settle it first.
export const MAX_LEVEL = 65_535;

// By activity: standing or waiting, then on the way (LEAVING, GOING, COMING).
const STILL_MODE = Uint8Array.of(
  MODE_BED, MODE_BUSY, MODE_BUSY, MODE_BUSY, MODE_HOME, MODE_DOORSTEP, MODE_PLAZA, MODE_GREEN, MODE_VISIT,
);
const MOVING_MODE = Uint8Array.of(
  MODE_BED, MODE_BUSY, MODE_BUSY, MODE_BUSY, MODE_HOME, MODE_DOORSTEP, MODE_TRAVEL, MODE_TRAVEL, MODE_TRAVEL,
);

// A visitor indoors is visiting; at an empty house's door it only waits, which eases nothing.
export function pickMode(phase: number, activity: number): number {
  if (phase === PHASE_LEAVING || phase >= FIRST_WALKING) return MOVING_MODE[activity];
  return phase === PHASE_STAYING && activity === ACTIVITY_VISIT ? MODE_TRAVEL : STILL_MODE[activity];
}

// Staying in with housemates counts as family time (Ruling 4).
export function getMode(life: Life, errands: Errands, blob: number): number {
  const mode = pickMode(errands.phase[blob], errands.activity[blob]);
  return mode === MODE_HOME && life.housemates[blob] > 0 ? MODE_FAMILY : mode;
}

// The relief a mode takes off a need each tick, else 0.
export function getRelief(mode: number, need: number): number {
  return Math.max(0, -NEED_RATES[mode * NEEDS + need]);
}

// Writes nothing, so the card can show a need not settled for hours.
export function computeNeedLevel(life: Life, errands: Errands, blob: number, need: number, tick: number): number {
  const perTick = NEED_RATES[getMode(life, errands, blob) * NEEDS + need];
  const level = life.needs[blob * NEEDS + need] + perTick * (tick - life.settleTick[blob]);
  return Math.min(MAX_LEVEL, Math.max(0, level));
}

export function settleNeeds(life: Life, errands: Errands, blob: number, tick: number): void {
  const elapsed = tick - life.settleTick[blob];
  if (elapsed <= 0) return;
  life.settleTick[blob] = tick;
  const rates = getMode(life, errands, blob) * NEEDS;
  const base = blob * NEEDS;
  for (let need = 0; need < NEEDS; need++) {
    life.needs[base + need] = Math.min(MAX_LEVEL, Math.max(0, life.needs[base + need] + NEED_RATES[rates + need] * elapsed));
  }
}

export function relieveNeed(life: Life, blob: number, need: number, amount: number): void {
  const at = blob * NEEDS + need;
  life.needs[at] = Math.max(0, life.needs[at] - amount);
}

export function recordMealEaten(life: Life, errands: Errands, blob: number, tick: number): void {
  settleNeeds(life, errands, blob, tick);
  relieveNeed(life, blob, NEED_HUNGER, MEAL_RELIEF);
}
