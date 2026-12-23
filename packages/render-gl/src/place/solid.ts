import { OUTLINE } from '../map/colours.ts';

// Where a sprite instance has atlas x SOLID_X, both painters fill its quad with the colour its atlas y names in
// SOLID_COLOURS, so a UI mark needs no art and keeps the one instanced draw and the sprites' order.
export const SOLID_X = -1;
export const SOLID_DARK = 0;
export const SOLID_LIGHT = 1;
// OUTLINE is also the place's background.
export const SOLID_COLOURS: readonly number[] = [OUTLINE, 0xf6f0de];
