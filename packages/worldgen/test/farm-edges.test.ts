import { describe, expect, it } from 'vitest';
import { plantFarmland } from '../src/settle/farm.ts';
import { CAPITAL, TOWN, type Settlement } from '../src/settle/settle.ts';

// Cases the golden worlds barely see. Expected pictures are tools/worldgen/settle.py's farm.
const SEED = 4;

// A glyph for each biome code up to broadleaf forest: sea, lake, grassland, farmland and forest.
const GLYPHS = '~L.fd';

// The capital's window is exactly 9 rows, so nothing here is clipped above or below.
const GRASS = Array.from({ length: 9 }, () => '.'.repeat(12));

function parseBiome(rows: readonly string[]): Uint8Array {
  return Uint8Array.from(rows.join(''), (glyph) => GLYPHS.indexOf(glyph));
}

function formatRows(biome: Uint8Array, width: number): string[] {
  const rows: string[] = [];
  for (let start = 0; start < biome.length; start += width) {
    rows.push(Array.from(biome.subarray(start, start + width), (code) => GLYPHS[code]).join(''));
  }
  return rows;
}

function buildSettlementAt(width: number, x: number, y: number, tier: number): Settlement {
  return { id: 0, x, y, tier, population: 1_000, uid: y * width + x, landmarks: [] };
}

function plantFields(rows: readonly string[], x: number, y: number, tier: number): string[] {
  const width = rows[0].length;
  return formatRows(plantFarmland(SEED, width, parseBiome(rows), [buildSettlementAt(width, x, y, tier)]), width);
}

describe('the farmland choices the goldens barely see', () => {
  it('stops a capital near the left edge at column 0, not wrapping its fields onto the row above', () => {
    // At x = 2 an unclipped window reads (-1, 4) as (11, 3) and farms it whatever the draw. Clipping a column too many
    // would leave column 0 bare.
    expect(plantFields(GRASS, 2, 4, CAPITAL)).toEqual([
      '............',
      '..ff........',
      'fffff.......',
      'fffff.......',
      'ff.fff......',
      'ffffff......',
      'fffff.......',
      '..ff........',
      '............',
    ]);
  });

  it('stops a capital near the right edge at the last column, not wrapping its fields onto the row below', () => {
    // At x = 9 an unclipped window reads (12, 4) as (0, 5) and farms it whatever the draw. Clipping a column too many
    // would leave column 11 bare.
    expect(plantFields(GRASS, 9, 4, CAPITAL)).toEqual([
      '............',
      '........ff..',
      '.......fffff',
      '......ffffff',
      '......fff.ff',
      '.......fffff',
      '.......fffff',
      '........fff.',
      '............',
    ]);
  });

  it('returns a new array and leaves the biome it was given as it was', () => {
    // Only the input afterwards shows a farm that wrote into it. The forest at (2, 1) stays: its squared distance is 5,
    // and the radius allows 4 plus a draw of 0.
    const rows = ['.........', '..d......', '....d....', '......~..', '.........'];
    const biome = parseBiome(rows);
    const before = biome.slice();
    const out = plantFarmland(SEED, rows[0].length, biome, [buildSettlementAt(rows[0].length, 4, 2, TOWN)]);
    expect(biome).toEqual(before);
    expect(formatRows(out, rows[0].length)).toEqual([
      '...fff...',
      '..dffff..',
      '..ffdff..',
      '..ffff~..',
      '...ff....',
    ]);
  });
});
