import { ROAD_CLASS_NAMES } from '@nomos/sim-protocol/world-map';
import { describe, expect, it } from 'vitest';
import { BAND, BORDER, DECK, HIGHWAY, RAIL, RIVER, ROAD, buildOverlay, type Overlay } from '../src/map.ts';
import { createTinyWorld } from './tiny-world.ts';

function readRow(o: Overlay, y: number, x0: number, x1: number): number[] {
  return [...o.pixels.subarray(y * o.width + x0, y * o.width + x1 + 1)];
}

function readColumn(o: Overlay, x: number, y0: number, y1: number): number[] {
  const out: number[] = [];
  for (let y = y0; y <= y1; y++) out.push(o.pixels[y * o.width + x]);
  return out;
}

const TWO = { country: new Uint8Array([1, 2]), countries: { capital: new Int32Array([0, 1]), colour: new Uint8Array([0, 1]) } };
const FLOW = { river: new Uint8Array([1, 0, 0]), receiver: new Int32Array([1, -1, -1]) };
const ROAD_0_1 = { roads: { offsets: new Int32Array([0, 2]), cells: new Int32Array([0, 1]) } };
const BRIDGED = { roads: { offsets: new Int32Array([0, 3]), cells: new Int32Array([0, 1, 2]) }, bridges: new Int32Array([1]) };
// A major road from cell 0 to cell 1, and a minor one on from cell 1 to cell 2.
const CLASSED = {
  roads: { offsets: new Int32Array([0, 2, 4]), cells: new Int32Array([0, 1, 1, 2]) },
  roadClass: Uint8Array.from(['major', 'minor'] as const, (name) => ROAD_CLASS_NAMES.indexOf(name)),
};

describe('the map overlay', () => {
  it("draws borders on cell edges, as test_worldgen.py checks the previews'", () => {
    const narrow = buildOverlay(createTinyWorld(2, 1, TWO), 'country');
    for (let y = 0; y < 8; y++) expect(readRow(narrow, y, 5, 9)).toEqual([0, BAND, BORDER, BAND + 1, 0]);
    const wide = buildOverlay(createTinyWorld(2, 1, TWO), 'region');
    for (let y = 0; y < 16; y++) expect(readRow(wide, y, 12, 19)).toEqual([0, BAND, BAND, BORDER, BORDER, BAND + 1, BAND + 1, 0]);
    const stacked = buildOverlay(createTinyWorld(1, 2, TWO), 'country');
    for (let x = 0; x < 8; x++) expect(readColumn(stacked, x, 5, 9)).toEqual([0, BAND, BORDER, BAND + 1, 0]);
    const coast = buildOverlay(createTinyWorld(3, 1, { ...TWO, country: new Uint8Array([1, 0, 2]) }), 'country');
    expect(coast.pixels.every((value) => value === 0)).toBe(true);
  });

  it('draws a river from centre to centre, a pixel wider at size 3', () => {
    const thin = buildOverlay(createTinyWorld(3, 1, FLOW), 'country');
    expect(readRow(thin, 4, 3, 13)).toEqual([0, ...Array<number>(9).fill(RIVER), 0]);
    expect(thin.pixels.filter((value) => value === RIVER)).toHaveLength(9);
    const broad = buildOverlay(createTinyWorld(3, 1, { ...FLOW, river: new Uint8Array([3, 0, 0]) }), 'region');
    expect(readRow(broad, 8, 7, 27)).toEqual([0, ...Array<number>(19).fill(RIVER), 0]);
    expect(broad.pixels.filter((value) => value === RIVER)).toHaveLength(57);
  });

  it('dashes roads, and draws them over sea lanes', () => {
    const dotted = [ROAD, 0, ROAD, 0, ROAD, 0, ROAD, 0, ROAD];
    expect(readRow(buildOverlay(createTinyWorld(2, 1, ROAD_0_1), 'country'), 4, 4, 12)).toEqual(dotted);
    const both = { ...ROAD_0_1, lanes: ROAD_0_1.roads };
    expect(readRow(buildOverlay(createTinyWorld(2, 1, both), 'country'), 4, 4, 12)).toEqual(dotted);
    const region = readRow(buildOverlay(createTinyWorld(2, 1, ROAD_0_1), 'region'), 8, 7, 26);
    expect(region).toEqual([0, 3, 3, 3, 0, 3, 3, 3, 0, 3, 3, 3, 0, 3, 3, 3, 0, 3, 3, 0].map((v) => (v ? ROAD : 0)));
  });

  it('draws a major road solid in HIGHWAY, over a minor one dotted in ROAD', () => {
    const country = readRow(buildOverlay(createTinyWorld(3, 1, CLASSED), 'country'), 4, 4, 20);
    expect(country).toEqual([...Array<number>(9).fill(HIGHWAY), 0, ROAD, 0, ROAD, 0, ROAD, 0, ROAD]);
    const region = readRow(buildOverlay(createTinyWorld(3, 1, CLASSED), 'region'), 8, 7, 42);
    const dotted = [3, 0, 3, 3, 3, 0, 3, 3, 3, 0, 3, 3, 3, 0, 3, 3, 0].map((v) => (v ? ROAD : 0));
    expect(region).toEqual([0, ...Array<number>(18).fill(HIGHWAY), ...dotted]);
  });

  it('marks both roads among the routes the flat view hides, RIVER to RAIL', () => {
    const marks = new Set(buildOverlay(createTinyWorld(3, 1, CLASSED), 'region').pixels);
    expect(marks).toEqual(new Set([0, ROAD, HIGHWAY]));
    for (const mark of [ROAD, HIGHWAY]) expect(mark >= RIVER && mark <= RAIL, `mark ${mark}`).toBe(true);
  });

  it('lays a bridge deck along its road, with a rail round it', () => {
    const level = buildOverlay(createTinyWorld(3, 1, BRIDGED), 'country');
    expect(readRow(level, 3, 10, 13)).toEqual([RAIL, RAIL, RAIL, RAIL]);
    expect(readRow(level, 4, 10, 13)).toEqual([RAIL, DECK, DECK, RAIL]);
    expect(readRow(level, 5, 10, 13)).toEqual([RAIL, RAIL, RAIL, RAIL]);
    const upright = buildOverlay(createTinyWorld(1, 3, BRIDGED), 'country');
    expect(readColumn(upright, 4, 10, 13)).toEqual([RAIL, DECK, DECK, RAIL]);
    expect(readRow(upright, 10, 3, 5)).toEqual([RAIL, RAIL, RAIL]);
  });
});
