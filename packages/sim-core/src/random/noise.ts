import { draw3 } from './draw.ts';
import { floorDiv, floorMod } from '../maths/int.ts';

// Ported from tools/worldgen/noise.py. Q15 fractions keep products in int32, so >> floors as Python does.
export const ONE = 1 << 15;

function mulQ15(a: number, bQ15: number): number {
  return (a * bQ15) >> 15;
}

function lerp(a: number, b: number, tQ15: number): number {
  return a + mulQ15(b - a, tQ15);
}

// Smoothstep for t in 0..ONE.
export function computeSmoothstep(t: number): number {
  return mulQ15(mulQ15(t, t), 3 * ONE - 2 * t);
}

// The top 16 bits, 0..65535.
function drawLatticeValue(seed: number, stream: number, octave: number, ix: number, iy: number): number {
  return draw3(seed, stream, octave, ix, iy) >>> 16;
}

export function sampleValueNoise(seed: number, stream: number, x: number, y: number, cell: number, octave = 0): number {
  const ix = floorDiv(x, cell);
  const iy = floorDiv(y, cell);
  const tx = computeSmoothstep(floorDiv(floorMod(x, cell) * ONE, cell));
  const ty = computeSmoothstep(floorDiv(floorMod(y, cell) * ONE, cell));
  const a = drawLatticeValue(seed, stream, octave, ix, iy);
  const b = drawLatticeValue(seed, stream, octave, ix + 1, iy);
  const c = drawLatticeValue(seed, stream, octave, ix, iy + 1);
  const d = drawLatticeValue(seed, stream, octave, ix + 1, iy + 1);
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

// Each octave halves cell (at least 1) and weight, on its own lattice.
export function sampleFbm(seed: number, stream: number, x: number, y: number, cell: number, octaves = 5): number {
  let total = 0;
  let weight = 0;
  let amp = 1 << octaves;
  for (let octave = 0; octave < octaves; octave++) {
    total += sampleValueNoise(seed, stream, x, y, Math.max(1, cell >> octave), octave) * amp;
    weight += amp;
    amp >>= 1;
  }
  return floorDiv(total, weight);
}
