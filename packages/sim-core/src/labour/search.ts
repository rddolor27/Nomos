import type { EconomyParams } from '../economy/params.ts';
import { STAT_HIRES, STAT_JOB_VISITS, STAT_SWITCHES } from '../economy/stats.ts';
import { PPM } from '../money/ppm.ts';
import { drawBelow2, drawBelow3, drawBelow4 } from '../random/draw.ts';
import { shuffleByKey } from '../random/shuffle.ts';
import { LABOUR_DRAW } from '../random/streams.ts';
import type { World } from '../world/world.ts';

// LABOUR_DRAW purposes, distinct across labour/: notice.ts takes 3, layoffs.ts 5.
const ORDER = 0;
const SAMPLE = 1;
const LOOK = 2;
const SLOW_SEARCHER = 4;

// M2.3 Ruling 4: fixed for life, keyed on the person alone (never a look, culture, household or wallet), and stored in
// no column, so nothing can show it.
export function isSlowSearcher(seed: number, person: number, slowSearcherPpm: number): boolean {
  if (slowSearcherPpm === 0) return false;
  return drawBelow2(seed, LABOUR_DRAW, person, SLOW_SEARCHER, PPM) < slowSearcherPpm;
}

// Drawn with replacement (A13).
export function drawSampledFirm(seed: number, month: number, household: number, sample: number, firms: number): number {
  return drawBelow4(seed, LABOUR_DRAW, month, household, sample, SAMPLE, firms);
}

// A hire ends the spell, so a layoff before month end starts a new one.
function hire(world: World, household: number, firm: number): void {
  world.agents.employer[household] = firm;
  world.firms.employees[firm]++;
  world.firms.vacancy[firm] = 0;
  world.economyScratch.spellMonths[household] = 0;
}

// A4, A13.
function searchUnemployed(world: World, params: EconomyParams, month: number, household: number): void {
  const firms = world.firms;
  const stats = world.economyScratch.stats;
  const wantedCents = world.agents.reservationWage[household];
  const slow = isSlowSearcher(world.seed, household, params.slowSearcherPpm);
  const visits = slow ? params.slowJobSearches : params.jobSearches;
  for (let k = 0; k < visits; k++) {
    stats[STAT_JOB_VISITS]++;
    const f = drawSampledFirm(world.seed, month, household, k, firms.count[0]);
    if (firms.vacancy[f] !== 0 && firms.wage[f] >= wantedCents) {
      hire(world, household, f);
      stats[STAT_HIRES]++;
      return;
    }
  }
}

// A13: looks always when underpaid, else with chance pi; moves only for a strictly higher wage.
function searchEmployed(world: World, params: EconomyParams, month: number, household: number): void {
  const firms = world.firms;
  const own = world.agents.employer[household];
  const underpaid = firms.wage[own] < world.agents.reservationWage[household];
  if (!underpaid && drawBelow3(world.seed, LABOUR_DRAW, month, household, LOOK, PPM) >= params.onJobSearchPpm) return;
  const f = drawSampledFirm(world.seed, month, household, 0, firms.count[0]);
  if (firms.vacancy[f] === 0 || firms.wage[f] <= firms.wage[own]) return;
  firms.employees[own]--;
  hire(world, household, f);
  world.economyScratch.stats[STAT_SWITCHES]++;
}

// A8: keyed order, never index order, since a vacancy goes to whoever reaches it first.
export function searchJobs(world: World, params: EconomyParams, month: number): void {
  const employer = world.agents.employer;
  const households = world.agents.count[0];
  const order = world.economyScratch.order;
  shuffleByKey(order, households, world.seed, LABOUR_DRAW, month, ORDER);
  for (let i = 0; i < households; i++) {
    const household = order[i];
    if (employer[household] < 0) searchUnemployed(world, params, month, household);
    else searchEmployed(world, params, month, household);
  }
}
