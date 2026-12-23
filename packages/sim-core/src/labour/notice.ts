import { STAT_FIRINGS } from '../economy/stats.ts';
import { drawBelow3 } from '../random/draw.ts';
import { LABOUR_DRAW } from '../random/streams.ts';
import type { World } from '../world/world.ts';

// Distinct from search.ts's purposes on the same stream.
const LAYOFF = 3;
// agents/store.ts's no-employer value.
const NO_FIRM = -1;

// Counted from 1 in household order; 0 for none.
function drawLayoffPlace(seed: number, month: number, firm: number, notice: number, employees: number): number {
  if (notice === 0 || employees === 0) return 0;
  return 1 + drawBelow3(seed, LABOUR_DRAW, month, firm, LAYOFF, employees);
}

// A14: a month-start notice takes effect at month end, after wages.
export function fireOnNotice(world: World, month: number): void {
  const firms = world.firms;
  const place = world.economyScratch.firmTally;
  const firmCount = firms.count[0];
  for (let f = 0; f < firmCount; f++) {
    place[f] = drawLayoffPlace(world.seed, month, f, firms.notice[f], firms.employees[f]);
    firms.notice[f] = 0;
  }
  const employer = world.agents.employer;
  const households = world.agents.count[0];
  let layoffs = 0;
  for (let h = 0; h < households; h++) {
    const f = employer[h];
    if (f < 0 || place[f] === 0) continue;
    place[f]--;
    if (place[f] === 0) {
      employer[h] = NO_FIRM;
      firms.employees[f]--;
      layoffs++;
    }
  }
  world.economyScratch.stats[STAT_FIRINGS] += layoffs;
}
