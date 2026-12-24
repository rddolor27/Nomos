import { STAT_FIRINGS } from '../economy/stats.ts';
import { shuffleByKey } from '../random/shuffle.ts';
import { LABOUR_DRAW } from '../random/streams.ts';
import type { World } from '../world/world.ts';

const SHOCK_ORDER = 5;
// agents/store.ts's no-employer value.
const NO_FIRM = -1;

// Runs right after closeFirmMonth marks the exiting firms (M2.3 Ruling 5).
export function layOffExiting(world: World): void {
  const { firms, agents, economyScratch } = world;
  const exiting = economyScratch.exiting;
  const firmCount = firms.count[0];
  let marked = 0;
  for (let f = 0; f < firmCount; f++) {
    if (exiting[f] === 0) continue;
    firms.employees[f] = 0;
    marked++;
  }
  if (marked === 0) return;
  const employer = agents.employer;
  const people = agents.count[0];
  let layoffs = 0;
  for (let h = 0; h < people; h++) {
    const f = employer[h];
    if (f < 0 || exiting[f] === 0) continue;
    employer[h] = NO_FIRM;
    layoffs++;
  }
  economyScratch.stats[STAT_FIRINGS] += layoffs;
}

// Unemployment shock: up to count employed, in a keyed order that depends on seed and day alone.
export function layOff(world: World, count: number, day: number): void {
  const { firms, agents, economyScratch } = world;
  const order = economyScratch.order;
  const employer = agents.employer;
  const people = agents.count[0];
  shuffleByKey(order, people, world.seed, LABOUR_DRAW, day, SHOCK_ORDER);
  let remaining = count;
  for (let i = 0; i < people && remaining > 0; i++) {
    const h = order[i];
    const f = employer[h];
    if (f < 0) continue;
    employer[h] = NO_FIRM;
    firms.employees[f]--;
    remaining--;
  }
  economyScratch.stats[STAT_FIRINGS] += count - remaining;
}
