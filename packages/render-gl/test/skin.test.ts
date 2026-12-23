import { expect, test } from 'vitest';
import { BUILT_SKINS, SKINS, pickAutoSkin, toBuiltSkin, readSkinFromQuery, type Skin } from '../src/skins/skin.ts';

type Level = 'dots' | 'town';
type Sample = [pxPerTile: number, agentsInView: number];

// The levels pickAutoSkin picks over a run of samples, each one starting from the level before it.
function follow(start: Skin, samples: Sample[]): Level[] {
  let skin: Skin = start;
  return samples.map(([pxPerTile, agentsInView]) => {
    const level = pickAutoSkin(skin, pxPerTile, agentsInView);
    skin = level;
    return level;
  });
}

test('reads the skin parameter', () => {
  expect(readSkinFromQuery('?skin=town')).toBe('town');
  expect(['?skin=dots', '?skin=blobs', 'skin=dots', '?x=1&skin=blobs&y=2'].map(readSkinFromQuery)).toEqual([
    'dots',
    'blobs',
    'dots',
    'blobs',
  ]);
  expect(['?skin=xyz', '?skin=', '', '?x=1'].map(readSkinFromQuery)).toEqual([null, null, null, null]);
});

// The town is built, though its code loads after the first frame: the renderer draws dots for it until then.
test('falls back to dots for the blobs alone', () => {
  expect([SKINS, BUILT_SKINS]).toEqual([['dots', 'blobs', 'town'], ['dots', 'town']]);
  expect(toBuiltSkin('blobs')).toBe('dots');
  expect(toBuiltSkin('town')).toBe('town');
  expect(toBuiltSkin('dots')).toBe('dots');
});

test('switches with hysteresis', () => {
  const cases: [current: Skin, pxPerTile: number, agentsInView: number, level: Level][] = [
    ['dots', 6.0, 100, 'dots'],
    ['dots', 6.9, 100, 'town'],
    ['town', 5.2, 100, 'town'],
    ['town', 5.0, 100, 'dots'],
    ['dots', 20, 9001, 'dots'],
    ['dots', 20, 9000, 'town'],
    ['town', 20, 10350, 'town'],
    ['town', 20, 10351, 'dots'],
  ];

  expect(cases.map(([current, px, agents]) => pickAutoSkin(current, px, agents))).toEqual(cases.map(([, , , level]) => level));
});

test('takes the coarser of tile size and headcount', () => {
  // Tile size and headcount disagree in the first four, so dots win; the last two sit on both limits at once.
  expect([
    pickAutoSkin('dots', 6.0, 100),
    pickAutoSkin('dots', 20, 9001),
    pickAutoSkin('town', 5.0, 10350),
    pickAutoSkin('town', 20, 10351),
    pickAutoSkin('dots', 6.9, 9000),
    pickAutoSkin('town', 5.1, 10350),
  ]).toEqual(['dots', 'dots', 'dots', 'dots', 'town', 'town']);
});

test('holds a skin inside the hysteresis band', () => {
  const zoom = [5.0, 6.0, 6.8, 6.9, 7.0, 6.5, 6.0, 5.5, 5.1, 5.0, 5.5].map((px): Sample => [px, 100]);
  const crowd = [10450, 9500, 9000, 9700, 10350, 10351, 9700, 9000].map((agents): Sample => [20, agents]);

  expect(follow('dots', zoom)).toEqual(['dots', 'dots', 'dots', 'town', 'town', 'town', 'town', 'town', 'town', 'dots', 'dots']);
  expect(follow('dots', crowd)).toEqual(['dots', 'dots', 'town', 'town', 'town', 'dots', 'dots', 'town']);
});

test('enters the town from blobs on the terms it does from dots', () => {
  expect([
    pickAutoSkin('blobs', 6.8, 100),
    pickAutoSkin('blobs', 6.9, 100),
    pickAutoSkin('blobs', 20, 9001),
    pickAutoSkin('blobs', 20, 9000),
  ]).toEqual(['dots', 'town', 'dots', 'town']);
});
