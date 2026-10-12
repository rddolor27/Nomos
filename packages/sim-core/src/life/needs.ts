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

// A need changes only when a blob's state does (M3.2 Ruling 1): it settles as level + rate × the ticks since its last settle, clamped
// to the Uint16 range, with the rate of the mode the blob was in over that whole stretch. So whatever changes a blob's mode settles
// it first, while its phase and activity still say what it was doing, and no pass decays a need every tick.
export const MAX_LEVEL = 65_535;

// By activity: the mode of a blob standing still or waiting, then of one on its way (LEAVING, GOING and COMING).
const STILL_MODE = Uint8Array.of(
  MODE_BED, MODE_BUSY, MODE_BUSY, MODE_BUSY, MODE_HOME, MODE_DOORSTEP, MODE_PLAZA, MODE_GREEN, MODE_VISIT,
);
const MOVING_MODE = Uint8Array.of(
  MODE_BED, MODE_BUSY, MODE_BUSY, MODE_BUSY, MODE_HOME, MODE_DOORSTEP, MODE_TRAVEL, MODE_TRAVEL, MODE_TRAVEL,
);

// A visitor stands in two ways: indoors with its friend, which is the visit, and at the door of an empty house, which is only a
// moment of waiting and eases nothing.
export function modeOf(phase: number, activity: number): number {
  if (phase === PHASE_LEAVING || phase >= FIRST_WALKING) return MOVING_MODE[activity];
  return phase === PHASE_STAYING && activity === ACTIVITY_VISIT ? MODE_TRAVEL : STILL_MODE[activity];
}

// The mode of a blob as it is: staying in at home is the family's when the blob has housemates, who are its household and its family
// (Ruling 4), and the blob's own when it lives alone.
export function modeAt(life: Life, errands: Errands, blob: number): number {
  const mode = modeOf(errands.phase[blob], errands.activity[blob]);
  return mode === MODE_HOME && life.housemates[blob] > 0 ? MODE_FAMILY : mode;
}

// What a mode takes off a need each tick: the rate when it is a relief, else nothing. The life system's drive for an outing is
// the relief it brings (life/choose.ts).
export function reliefOf(mode: number, need: number): number {
  return Math.max(0, -NEED_RATES[mode * NEEDS + need]);
}

// A need as of `tick` for a reader: the level at its last settle carried on at the rate of the mode the blob is in, and clamped. It
// writes nothing, so the card can show a need that nothing has settled for hours.
export function levelAt(life: Life, errands: Errands, blob: number, need: number, tick: number): number {
  const perTick = NEED_RATES[modeAt(life, errands, blob) * NEEDS + need];
  const level = life.needs[blob * NEEDS + need] + perTick * (tick - life.settleTick[blob]);
  return Math.min(MAX_LEVEL, Math.max(0, level));
}

export function settleNeeds(life: Life, errands: Errands, blob: number, tick: number): void {
  const elapsed = tick - life.settleTick[blob];
  if (elapsed <= 0) return;
  life.settleTick[blob] = tick;
  const rates = modeAt(life, errands, blob) * NEEDS;
  const base = blob * NEEDS;
  for (let need = 0; need < NEEDS; need++) {
    life.needs[base + need] = Math.min(MAX_LEVEL, Math.max(0, life.needs[base + need] + NEED_RATES[rates + need] * elapsed));
  }
}

export function relieveNeed(life: Life, blob: number, need: number, amount: number): void {
  const at = blob * NEEDS + need;
  life.needs[at] = Math.max(0, life.needs[at] - amount);
}

// A blob that has just sat down to eat: its needs settle to now, and the meal takes its lump off hunger.
export function mealEaten(life: Life, errands: Errands, blob: number, tick: number): void {
  settleNeeds(life, errands, blob, tick);
  relieveNeed(life, blob, NEED_HUNGER, MEAL_RELIEF);
}
