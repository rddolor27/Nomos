export const PPM = 1_000_000;

// floor(cents x ppm / PPM) for whole |cents| <= MAX_SAFE_CENTS and ppm in 0..PPM. Splitting cents at PPM keeps products
// exact, and below 2^34 x PPM the division cannot round across a whole quotient.
export function mulPpm(cents: number, ppm: number): number {
  const hi = Math.floor(cents / PPM);
  const lo = cents - hi * PPM;
  return hi * ppm + Math.floor((lo * ppm) / PPM);
}

// Ceiling, on mulPpm's domain. 0 - x, not -x: -0 would change the state hash.
export function mulPpmUp(cents: number, ppm: number): number {
  return 0 - mulPpm(-cents, ppm);
}
