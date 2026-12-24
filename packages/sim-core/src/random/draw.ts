const GOLDEN_RATIO = 0x9e3779b9;

// lowbias32 (Chris Wellons, public domain), ported from tools/worldgen/rng.py. Signed, for drawBelowN; mix is unsigned.
function mixBits(x: number): number {
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  return x ^ (x >>> 16);
}

export function mixToUint32(x: number): number {
  return mixBits(x) >>> 0;
}

// Hashing the seed first gives neighbouring seeds unrelated worlds.
function hashStream(seed: number, stream: number): number {
  return mixToUint32(mixToUint32(seed ^ GOLDEN_RATIO) ^ stream);
}

export function draw(seed: number, stream: number, ...keys: number[]): number {
  let h = hashStream(seed, stream);
  for (let i = 0; i < keys.length; i++) h = mixToUint32(h ^ keys[i]);
  return h;
}

// Fixed arity for per-tick code, since a rest parameter allocates.
export function draw1(seed: number, stream: number, a: number): number {
  return mixToUint32(hashStream(seed, stream) ^ a);
}

export function draw2(seed: number, stream: number, a: number, b: number): number {
  return mixToUint32(draw1(seed, stream, a) ^ b);
}

export function draw3(seed: number, stream: number, a: number, b: number, c: number): number {
  return mixToUint32(draw2(seed, stream, a, b) ^ c);
}

export function draw4(seed: number, stream: number, a: number, b: number, c: number, d: number): number {
  return mixToUint32(draw3(seed, stream, a, b, c) ^ d);
}

// V8 boxes a draw of 2^31 or more that crosses a call it has not inlined, so per-tick code uses drawBelowN, exactly
// drawN % n. The mixing passes signed small integers and goes unsigned only in the returning function.
function hashStreamBits(seed: number, stream: number): number {
  return mixBits(mixBits(seed ^ GOLDEN_RATIO) ^ stream);
}

export function drawBelow2(seed: number, stream: number, a: number, b: number, n: number): number {
  return (mixBits(mixBits(hashStreamBits(seed, stream) ^ a) ^ b) >>> 0) % n;
}

export function drawBelow3(seed: number, stream: number, a: number, b: number, c: number, n: number): number {
  return (mixBits(mixBits(mixBits(hashStreamBits(seed, stream) ^ a) ^ b) ^ c) >>> 0) % n;
}

export function drawBelow4(seed: number, stream: number, a: number, b: number, c: number, d: number, n: number): number {
  return (mixBits(mixBits(mixBits(mixBits(hashStreamBits(seed, stream) ^ a) ^ b) ^ c) ^ d) >>> 0) % n;
}

// % agrees with Python only on an unsigned dividend (R9); the extra >>> 0 satisfies the generator lint.
export function drawKeyedBelow(n: number, seed: number, stream: number, ...keys: number[]): number {
  return (draw(seed, stream, ...keys) >>> 0) % n;
}
