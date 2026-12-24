import { BIOME_NAMES, ROAD_CLASS_NAMES, type PathTable, type WorldMap } from '@nomos/sim-protocol/world-map';
import type { MapView } from './camera.ts';

// Palette indices, in mapdraw.py's drawing order; 0 is none. Country colour c's band is BAND + c. The flat Countries
// view hides RIVER to RAIL, as countries.png draws neither water nor routes over its fills.
export const RIVER = 1;
export const LANE = 2;
export const ROAD = 3;
export const HIGHWAY = 4;
export const DECK = 5;
export const RAIL = 6;
export const BORDER = 7;
export const BAND = 8;

// One view's overlay in art pixels: 8 a cell in the Country view and 16 in the Region view.
export interface Overlay {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

const LAKE = BIOME_NAMES.indexOf('lake');
const MINOR = ROAD_CLASS_NAMES.indexOf('minor');
const MAJOR = ROAD_CLASS_NAMES.indexOf('major');

// mapdraw.py's sizes.
const MARKS = {
  country: { tilePx: 8, river: 1, dash: 1, gap: 1, thick: 1, along: 4, across: 3, line: 1, band: 1 },
  region: { tilePx: 16, river: 2, dash: 2, gap: 2, thick: 2, along: 8, across: 5, line: 2, band: 2 },
} as const;

type Marks = (typeof MARKS)[MapView];

interface Pen {
  readonly map: WorldMap;
  readonly marks: Marks;
  readonly out: Overlay;
}

function fill(pen: Pen, x0: number, y0: number, x1: number, y1: number, value: number): void {
  const { width, height, pixels } = pen.out;
  for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x++) pixels[y * width + x] = value;
  }
}

function getCellCentre(pen: Pen, cell: number): [number, number] {
  const { tilePx } = pen.marks;
  const x = cell % pen.map.width;
  return [x * tilePx + (tilePx >> 1), ((cell - x) / pen.map.width) * tilePx + (tilePx >> 1)];
}

// mapdraw.py's _dots: squares where k % period < dash, so 1 of 1 draws every step.
function strokeLine(pen: Pen, a: number, b: number, size: number, dash: number, period: number, value: number): void {
  const [ax, ay] = getCellCentre(pen, a);
  const [bx, by] = getCellCentre(pen, b);
  const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  for (let k = 0; k <= steps; k++) {
    if (k % period >= dash) continue;
    const x = ax + Math.floor(((bx - ax) * k) / steps);
    const y = ay + Math.floor(((by - ay) * k) / steps);
    fill(pen, x, y, x + size - 1, y + size - 1, value);
  }
}

// Mirrors mapdraw.py's _rivers.
function drawRivers(pen: Pen): void {
  const { river, receiver, biome } = pen.map;
  for (let cell = 0; cell < receiver.length; cell++) {
    const to = receiver[cell];
    if (to < 0 || !(river[cell] || (biome[cell] === LAKE && river[to]))) continue;
    strokeLine(pen, cell, to, pen.marks.river + Number(river[cell] === 3), 1, 1, RIVER);
  }
}

function drawPath(pen: Pen, table: PathTable, p: number, dash: number, period: number, value: number): void {
  for (let k = table.offsets[p]; k + 1 < table.offsets[p + 1]; k++) {
    strokeLine(pen, table.cells[k], table.cells[k + 1], pen.marks.thick, dash, period, value);
  }
}

function drawRoads(pen: Pen, kind: number, dash: number, period: number, value: number): void {
  const { roads, roadClass } = pen.map;
  for (let p = 0; p + 1 < roads.offsets.length; p++) {
    if (roadClass[p] === kind) drawPath(pen, roads, p, dash, period, value);
  }
}

// mapdraw.py's _routes: major roads go over lanes and minor roads.
function drawRoutes(pen: Pen): void {
  const { dash, gap } = pen.marks;
  const { lanes } = pen.map;
  for (let p = 0; p + 1 < lanes.offsets.length; p++) drawPath(pen, lanes, p, dash, dash + gap, LANE);
  drawRoads(pen, MINOR, dash, dash + gap, ROAD);
  drawRoads(pen, MAJOR, 1, 1, HIGHWAY);
}

// mapdraw.py's _bridges: judged at a cell's first visit.
function findFlatRoads(map: WorldMap): Map<number, boolean> {
  const { offsets, cells } = map.roads;
  const flat = new Map<number, boolean>();
  for (let p = 0; p + 1 < offsets.length; p++) {
    const first = offsets[p];
    const last = offsets[p + 1] - 1;
    for (let k = first; k <= last; k++) {
      if (flat.has(cells[k])) continue;
      const a = cells[Math.max(first, k - 1)];
      const b = cells[Math.min(last, k + 1)];
      const across = Math.abs((b % map.width) - (a % map.width));
      flat.set(cells[k], across >= Math.abs(Math.floor(b / map.width) - Math.floor(a / map.width)));
    }
  }
  return flat;
}

function drawBridges(pen: Pen): void {
  const flat = findFlatRoads(pen.map);
  const { along, across } = pen.marks;
  for (const cell of pen.map.bridges) {
    const [x, y] = getCellCentre(pen, cell);
    const [dx, dy] = flat.get(cell) ? [along, across] : [across, along];
    const x0 = x - (dx >> 1);
    const y0 = y - (dy >> 1);
    const x1 = x + ((dx - 1) >> 1);
    const y1 = y + ((dy - 1) >> 1);
    fill(pen, x0, y0, x1, y1, RAIL);
    fill(pen, x0 + 1, y0 + 1, x1 - 1, y1 - 1, DECK);
  }
}

// Mirrors mapdraw.py's _strip.
function drawStrip(pen: Pen, cell: number, vertical: boolean, start: number, width: number, value: number): void {
  const { tilePx } = pen.marks;
  const x = (cell % pen.map.width) * tilePx;
  const y = Math.floor(cell / pen.map.width) * tilePx;
  if (vertical) fill(pen, x + tilePx + start, y, x + tilePx + start + width - 1, y + tilePx - 1, value);
  else fill(pen, x, y + tilePx + start, x + tilePx - 1, y + tilePx + start + width - 1, value);
}

// mapdraw.py's _edges; the flag marks a vertical edge.
function findBorderEdges(map: WorldMap): [number, number, boolean][] {
  const { width, height, country } = map;
  const out: [number, number, boolean][] = [];
  for (let cell = 0; cell < country.length; cell++) {
    const k = country[cell];
    if (k === 0) continue;
    const east = country[cell + 1];
    if ((cell % width) + 1 < width && east !== 0 && east !== k) out.push([cell, cell + 1, true]);
    const south = country[cell + width];
    if (Math.floor(cell / width) + 1 < height && south !== 0 && south !== k) out.push([cell, cell + width, false]);
  }
  return out;
}

// mapdraw.py's _borders: every line goes over every band, so lines run unbroken over the corners.
function drawBorders(pen: Pen): void {
  const { line, band } = pen.marks;
  const { country, countries } = pen.map;
  const getBand = (cell: number): number => BAND + countries.colour[country[cell] - 1];
  const edges = findBorderEdges(pen.map);
  const near = -((line + 1) >> 1);
  for (const [cell, other, vertical] of edges) {
    drawStrip(pen, cell, vertical, near - band, band, getBand(cell));
    drawStrip(pen, cell, vertical, line >> 1, band, getBand(other));
  }
  for (const [cell, , vertical] of edges) drawStrip(pen, cell, vertical, near, line, BORDER);
}

export function buildOverlay(map: WorldMap, view: MapView): Overlay {
  const marks = MARKS[view];
  const width = map.width * marks.tilePx;
  const height = map.height * marks.tilePx;
  const pen: Pen = { map, marks, out: { width, height, pixels: new Uint8Array(width * height) } };
  drawRivers(pen);
  drawRoutes(pen);
  drawBridges(pen);
  drawBorders(pen);
  return pen.out;
}
