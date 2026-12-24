import { floorDiv, floorMod } from '../maths/int.ts';

export { SUNRISE, SUNSET } from './day-length.ts';

export const TICKS_PER_DAY = 1440;
export const DAYS_PER_WEEK = 7;
export const DAYS_PER_SEASON = 28;
export const DAYS_PER_YEAR = 112;
export const TICKS_PER_YEAR = TICKS_PER_DAY * DAYS_PER_YEAR;
// Lengnick's month (owner, 10 October 2026); it ignores weeks and seasons.
export const DAYS_PER_MONTH = 21;

const WORKDAYS_PER_WEEK = 5;

export function getDay(tick: number): number {
  return floorDiv(tick, TICKS_PER_DAY);
}

export function getMinuteOfDay(tick: number): number {
  return floorMod(tick, TICKS_PER_DAY);
}

export function getYear(day: number): number {
  return floorDiv(day, DAYS_PER_YEAR) + 1;
}

export function getDayOfYear(day: number): number {
  return floorMod(day, DAYS_PER_YEAR);
}

export function getSeason(day: number): number {
  return floorDiv(getDayOfYear(day), DAYS_PER_SEASON);
}

export function getDayOfSeason(day: number): number {
  return floorMod(getDayOfYear(day), DAYS_PER_SEASON) + 1;
}

export function getMonth(day: number): number {
  return floorDiv(day, DAYS_PER_MONTH);
}

export function getDayOfMonth(day: number): number {
  return floorMod(day, DAYS_PER_MONTH);
}

export function getWeekday(day: number): number {
  return floorMod(day, DAYS_PER_WEEK);
}

export function isRestDay(day: number): boolean {
  return getWeekday(day) >= WORKDAYS_PER_WEEK;
}

export function computeTick(year: number, season: number, dayInSeason: number, minute: number): number {
  const day = (year - 1) * DAYS_PER_YEAR + season * DAYS_PER_SEASON + (dayInSeason - 1);
  return day * TICKS_PER_DAY + minute;
}
