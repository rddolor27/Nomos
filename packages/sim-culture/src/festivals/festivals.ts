import { DAYS_PER_YEAR, FESTIVAL, draw2 } from '@nomos/sim-core/kernels';

// Stand-in until M3.7's festival table (R8).
export const STAND_IN_FESTIVAL_DAYS = 10;

// Keyed by stable uid, never index, so relabelling moves no festival (R8).
export function isFestivalToday(seed: number, uid: number, day: number): boolean {
  return draw2(seed, FESTIVAL, uid, day) % DAYS_PER_YEAR < STAND_IN_FESTIVAL_DAYS;
}
