import { take, type Arena } from '../memory/arena.ts';
import { PPM, mulPpm } from './ppm.ts';

const STEP_BITS = 4;
export const BINS_PER_OCTAVE = 1 << STEP_BITS;
const OCTAVES = 53;
// Bin 0 holds zeros; octave k holds 2^k to 2^(k+1) - 1 in 16 steps.
export const HISTOGRAM_BINS = 1 + OCTAVES * BINS_PER_OCTAVE;

const TWO_POW_32 = 4_294_967_296;

export interface Histogram {
  readonly count: Float64Array;
  readonly sum: Float64Array;
}

// Not canonical: the day pass refills it, so it is not hashed.
export function createHistogram(arena: Arena): Histogram {
  return {
    count: take(arena, Float64Array, HISTOGRAM_BINS, false),
    sum: take(arena, Float64Array, HISTOGRAM_BINS, false),
  };
}

export function clearHistogram(h: Histogram): void {
  h.count.fill(0);
  h.sum.fill(0);
}

// aligned has its leading one at bit 31; the next STEP_BITS bits pick the step.
function composeBin(octave: number, aligned: number): number {
  const step = (aligned >>> (31 - STEP_BITS)) & (BINS_PER_OCTAVE - 1);
  return 1 + octave * BINS_PER_OCTAVE + step;
}

// For integers 0 <= v < 2^53.
export function findBin(v: number): number {
  if (v < 1) return 0;
  const hi = Math.floor(v / TWO_POW_32);
  const lo = v >>> 0;
  if (hi === 0) {
    const loLead = Math.clz32(lo);
    return composeBin(31 - loLead, lo << loLead);
  }
  // hi is under 2^21, so the shift of lo stays within 1 to 21 bits.
  const hiLead = Math.clz32(hi);
  return composeBin(63 - hiLead, (hi << hiLead) | (lo >>> (32 - hiLead)));
}

export function addValue(h: Histogram, v: number): void {
  const bin = findBin(v);
  h.count[bin] += 1;
  h.sum[bin] += v;
}

// Bins above the cut count in full and the cut bin pro rata, which drifts from a sort by 0.03 points (R6).
export function computeTopShare(h: Histogram, topPpm: number): number {
  let entries = 0;
  let total = 0;
  for (let bin = 0; bin < HISTOGRAM_BINS; bin++) {
    entries += h.count[bin];
    total += h.sum[bin];
  }
  if (total === 0) return 0;
  let wanted = mulPpm(entries, topPpm);
  let top = 0;
  for (let bin = HISTOGRAM_BINS - 1; bin >= 0 && wanted > 0; bin--) {
    const n = h.count[bin];
    if (n <= wanted) {
      top += h.sum[bin];
      wanted -= n;
    } else {
      top += (h.sum[bin] * wanted) / n;
      wanted = 0;
    }
  }
  return Math.floor((top / total) * PPM);
}

// 1 - 2 x the Lorenz area, bin members holding equal shares. Rounded, since floats give 1 - 9/10 as 0.09999999999999998.
export function computeGiniPpm(h: Histogram): number {
  let entries = 0;
  let total = 0;
  let trapezoids = 0;
  for (let bin = 0; bin < HISTOGRAM_BINS; bin++) {
    const below = total;
    entries += h.count[bin];
    total += h.sum[bin];
    trapezoids += h.count[bin] * (below + total);
  }
  if (total === 0) return 0;
  return Math.round((1 - trapezoids / (entries * total)) * PPM);
}
