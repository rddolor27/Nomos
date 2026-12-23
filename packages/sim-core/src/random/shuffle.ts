import { drawBelow3 } from './draw.ts';

// Fisher-Yates with each swap keyed by (time, i, purpose), so the order depends on keys alone. random/ is not linted as
// hot, so allocation-free is kept by hand.
export function shuffleByKey(out: Int32Array, n: number, seed: number, stream: number, time: number, purpose: number): void {
  for (let i = 0; i < n; i++) out[i] = i;
  for (let i = n - 1; i > 0; i--) {
    const j = drawBelow3(seed, stream, time, i, purpose, i + 1);
    const held = out[i];
    out[i] = out[j];
    out[j] = held;
  }
}
