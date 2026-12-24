import { describe, expect, it } from 'vitest';
import { sailSeaLanes } from '../src/routes/lanes.ts';
import { TOWN, type Settlement } from '../src/settle/settle.ts';

// Cases the golden worlds barely see. Expected lanes are tools/worldgen/roads.py's.

// A glyph for each biome code up to grassland: sea, lake and land.
const GLYPHS = '~L.';

function buildLanes(rows: readonly string[], spots: readonly (readonly [number, number])[]): number[][] {
  const width = rows[0].length;
  const biome = Uint8Array.from(rows.join(''), (glyph) => GLYPHS.indexOf(glyph));
  const settlements: Settlement[] = spots.map(([x, y], id) => ({
    id,
    x,
    y,
    tier: TOWN,
    population: 1_000,
    uid: y * width + x,
    landmarks: [],
  }));
  return sailSeaLanes(width, rows.length, biome, settlements);
}

describe('the sea-lane choices the goldens barely see', () => {
  it('sails straight between two landmasses that touch at a corner', () => {
    // Two landmasses corner to corner: the sail meets its goal on its first step, which a search that looks only from sea
    // cells would miss.
    const rows = ['...~', '..~.', '.~..', '~...'];
    expect(buildLanes(rows, [[1, 1], [2, 2]])).toEqual([[5, 10]]);
  });

  it('does not count a lake shore as a port', () => {
    // Sea lies only beside (2, 2). Counting a lake as sea would make (1, 1) a port too.
    const rows = ['...L', '..L.', '.L..', 'L..~'];
    expect(buildLanes(rows, [[1, 1], [2, 2]])).toEqual([]);
  });

  it('passes over a pair with no sea between and joins the landmasses by a farther one', () => {
    // The nearest pair's port at (2, 2) is shut in a pocket of sea. Joining the landmasses on that failed pair would skip
    // the farther one and leave no lane.
    const rows = [
      '......~~~.....',
      '......~~~.....',
      '...~..~~~.....',
      '......~~~.....',
      '......~~~.....',
      '......~~~.....',
      '......~~~.....',
      '......~~~.....',
      '......~~~.....',
    ];
    expect(buildLanes(rows, [[2, 2], [5, 8], [9, 2]])).toEqual([[37, 50, 64, 78, 91, 104, 117]]);
  });

  it('sails pairs of equal distance by their lower cell first, then their higher', () => {
    // Of two pairs equally apart, the one with the lower cell sails first. Ordering by the higher cell or by list order
    // would swap them.
    const rows = [
      '~~~~~~~~~~~~~~~~~~',
      '~~.~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~.~~~~~.~~~',
      '~~~~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~',
      '~~.~~~~~~~~~~~~~~~',
      '~~~~~~~~~~~~~~~~~~',
    ];
    expect(buildLanes(rows, [[8, 3], [13, 3], [2, 1], [2, 6]])).toEqual([
      [20, 38, 56, 74, 92, 110],
      [62, 63, 64, 65, 66, 67],
      [20, 21, 22, 23, 24, 43, 62],
    ]);
  });
});
