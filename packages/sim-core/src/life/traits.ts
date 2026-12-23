import { draw1 } from '../random/draw.ts';
import { TRAIT_DRAW } from '../random/streams.ts';
import type { Life } from './store.ts';

// M3.2 Ruling 1: three bytes per blob from one keyed draw on its id, fixed for life and never from a look, culture or
// wallet. Sociable pulls to company, homebody to home, restless to anywhere new.
export const TRAIT_MEAN = 128;

export function drawTraits(life: Life, blob: number, seed: number, id: number): void {
  const word = draw1(seed, TRAIT_DRAW, id);
  life.sociable[blob] = word & 0xff;
  life.homebody[blob] = (word >>> 8) & 0xff;
  life.restless[blob] = (word >>> 16) & 0xff;
}
