// M3.1 part 3's build-time baseline: node packages/worldgen/scripts/time-places.ts [--worlds N]. Takes up to six places
// of each tier from the first standard worlds from 5EED0001, in context order, builds each once to warm it and once
// timed, and prints a line per tier. After each layout task a capital's and a city's median stays within 2x of the
// baseline's and their worst within 2.5x of its worst, on the same machine. Since M2.2c it times buildPlace, the layout
// and the ground, where the baseline also timed the walk loops and the street crowd, so only later lines compare.
import { parseArgs } from 'node:util';
import { TIER_NAMES } from '@nomos/sim-protocol/world-map';
import { buildPlace, generateWorld, listPlaceContexts, type PlaceContext } from '../src/index.ts';
import { computeMedian } from '../test/median.ts';

const FIRST_SEED = 0x5eed0001;
const WORLDS = 6;
const PER_TIER = 6;
const TIER_WIDTH = Math.max(...TIER_NAMES.map((tier) => tier.length));

function parseWorldCount(text: string): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`--worlds must be a whole number of at least 1, not ${text}`);
  return n;
}

// Wonders have no tier.
function pickSample(worlds: number): Map<string, PlaceContext[]> {
  const byTier = new Map(TIER_NAMES.map((tier): [string, PlaceContext[]] => [tier, []]));
  for (let k = 0; k < worlds; k++) {
    for (const ctx of listPlaceContexts(generateWorld(FIRST_SEED + k, 'standard'))) {
      const taken = ctx.tier === null ? undefined : byTier.get(ctx.tier);
      if (taken && taken.length < PER_TIER) taken.push(ctx);
    }
  }
  return byTier;
}

function timeBuild(ctx: PlaceContext): number {
  buildPlace(ctx);
  const start = performance.now();
  buildPlace(ctx);
  return performance.now() - start;
}

function formatTierLine(tier: string, ms: readonly number[]): string {
  return [
    tier.padEnd(TIER_WIDTH),
    `n=${ms.length}`,
    `median ${computeMedian(ms).toFixed(1)} ms`,
    `worst ${Math.max(...ms).toFixed(1)} ms`,
  ].join('  ');
}

const { values } = parseArgs({ options: { worlds: { type: 'string', default: String(WORLDS) } } });
for (const [tier, contexts] of pickSample(parseWorldCount(values.worlds))) {
  console.log(formatTierLine(tier, contexts.map(timeBuild)));
}
