import { floorDiv } from '@nomos/sim-core/kernels';
import { PLACE_TILE_PX as TILE } from '@nomos/sim-protocol/place';
import { MinHeap } from '../grid/heap.ts';
import { getX, getY } from '../grid/grid.ts';
import { ROUTE } from './keys.ts';
import { DIRS, OPEN, RANK, type Cell, type CellTest, type Site } from './site.ts';
import { findEdgeCell } from './terrain.ts';

export const INWARD: Readonly<Record<string, number>> = { n: 2, e: 3, s: 0, w: 1 };
const TURN_COST = 15;
// A road's width in tiles and its kind, by its role in the place (owner, 10 October 2026).
export const ROADS: Readonly<Record<string, readonly [width: number, kind: string]>> = {
  main: [3, 'stone'],
  street: [2, 'cobble'],
  country: [2, 'gravel'],
  track: [1, 'track'],
  lane: [1, 'path'],
};
const BRIDGE_ENDS: Readonly<Record<string, readonly [first: string, last: string]>> = {
  horizontal: ['end-left', 'end-right'],
  vertical: ['end-top', 'end-bottom'],
};

// A search state: a tile and the heading the road arrived on, as a cell index times four plus the heading.
function encodeState(site: Site, x: number, y: number, heading: number): number {
  return site.toCell(x, y) * 4 + heading;
}

function decodeCell(site: Site, state: number): Cell {
  const cell = floorDiv(state, 4);
  return [getX(cell, site.w), getY(cell, site.w)];
}

// Cheapest road from start to a tile where goal holds. It never turns on, into or out of water, so every river
// crossing is straight and has a bank tile at each end for a bridge. The heap pops by cost, then by push order, as
// place.py's heapq does with its sequence number.
export function findRoute(site: Site, start: Cell, heading: number, goal: CellTest): Cell[] | null {
  const [sx, sy] = start;
  const best = new Float64Array(site.w * site.h * 4).fill(Infinity);
  const prev = new Int32Array(best.length).fill(-1);
  const heap = new MinHeap(64);
  const first = encodeState(site, sx, sy, heading);
  best[first] = 0;
  heap.push(0, 0, first);
  const search = { best, prev, heap, seq: 0 };
  while (heap.size > 0) {
    heap.pop();
    const cost = heap.a;
    const state = heap.c;
    if (cost > best[state]) continue;
    const [x, y] = decodeCell(site, state);
    if (goal(x, y) && !(x === sx && y === sy)) return tracePathTo(site, state, prev);
    relax(site, x, y, state & 3, cost, search);
  }
  return null;
}

interface Search {
  best: Float64Array;
  prev: Int32Array;
  heap: MinHeap;
  seq: number;
}

function relax(site: Site, x: number, y: number, d: number, cost: number, search: Search): void {
  const bx = x - DIRS[d][0];
  const by = y - DIRS[d][1];
  for (let nd = 0; nd < DIRS.length; nd++) {
    if (nd === ((d + 2) & 3)) continue;
    const nx = x + DIRS[nd][0];
    const ny = y + DIRS[nd][1];
    if (!site.isInside(nx, ny)) continue;
    const step = site.computeRoadCost(nx, ny);
    if (step === null) continue;
    const turn = nd !== d;
    if (turn && isWetTurn(site, x, y, bx, by, nx, ny)) continue;
    const c = cost + step + (turn ? TURN_COST : 0);
    const next = encodeState(site, nx, ny, nd);
    if (c >= search.best[next]) continue;
    search.best[next] = c;
    search.prev[next] = encodeState(site, x, y, d);
    search.heap.push(c, ++search.seq, next);
  }
}

// Judges the tile itself, the one behind and the one ahead.
function isWetTurn(site: Site, x: number, y: number, bx: number, by: number, nx: number, ny: number): boolean {
  return site.isWater(x, y) || site.isWater(bx, by) || site.isWater(nx, ny);
}

function tracePathTo(site: Site, state: number, prev: Int32Array): Cell[] {
  const path = [decodeCell(site, state)];
  for (let s = prev[state]; s >= 0; s = prev[s]) path.push(decodeCell(site, s));
  return path.reverse();
}

// The tiles from a toward b in a line, stopping where a road may not go, before a long stretch of water, and short
// of the river where it does not cross.
export function traceStraightRoad(site: Site, a: Cell, b: Cell): Cell[] {
  let [x, y] = a;
  const [bx, by] = b;
  const dx = getSign(bx - x);
  const dy = getSign(by - y);
  const cells: Cell[] = [];
  while (site.isInside(x, y) && site.computeRoadCost(x, y) !== null) {
    if (site.isWater(x, y) && !isBridgeable(site, x, y, dx, dy)) break;
    cells.push([x, y]);
    if (x === bx && y === by) break;
    x += dx;
    y += dy;
  }
  while (cells.length > 0 && isWetEnd(site, cells[cells.length - 1])) cells.pop();
  return cells;
}

function getSign(v: number): number {
  return (v > 0 ? 1 : 0) - (v < 0 ? 1 : 0);
}

// Water ahead that a road may cross: at most four tiles of it, with road-worthy land beyond.
function isBridgeable(site: Site, x: number, y: number, dx: number, dy: number): boolean {
  let run = 0;
  while (site.isWater(x + dx * run, y + dy * run)) run++;
  const fx = x + dx * run;
  const fy = y + dy * run;
  return run <= 4 && site.isInside(fx, fy) && site.computeRoadCost(fx, fy) !== null;
}

function isWetEnd(site: Site, [x, y]: Cell): boolean {
  return site.isWater(x, y) || (site.hasWaterBeside(x, y) && !site.road[site.toCell(x, y)]);
}

// Lays one road tile. A tile keeps the highest-ranked kind laid on it and water stays water, and a tile no road may cross
// is left alone unless it is a road already.
export function layRoad(site: Site, x: number, y: number, kind: string): void {
  if (!site.isInside(x, y)) return;
  const c = site.toCell(x, y);
  if (site.computeRoadCost(x, y) === null && !site.road[c]) return;
  site.road[c] = 1;
  const rank = RANK.indexOf(site.kind[c]);
  if (OPEN.includes(site.kind[c]) || (rank >= 0 && rank < RANK.indexOf(kind))) site.kind[c] = kind;
}

// A street skips water, so a town's bridges are its main roads'.
export function layStreet(site: Site, x: number, y: number): void {
  if (!site.isWater(x, y)) layRoad(site, x, y, ROADS.street[1]);
}

// Skips water, as a street does.
export function layLane(site: Site, x: number, y: number): void {
  if (!site.isWater(x, y)) layRoad(site, x, y, ROADS.lane[1]);
}

// A lane or track crosses a river on footbridges or a paved causeway, a wider road on a stone bridge.
export function pave(site: Site, cells: readonly Cell[], role = 'lane'): void {
  const [width, kind] = ROADS[role];
  const spans = findWetSpans(site, cells, width);
  if (width === 1) {
    layNarrow(site, cells, spans, kind);
    return;
  }
  for (const [x, y] of cells) laySquare(site, x, y, width, kind);
  for (const [a, b] of spans) bridge(site, cells.slice(a, b + 1), role);
}

function layNarrow(site: Site, cells: readonly Cell[], spans: readonly [number, number][], kind: string): void {
  const crossing = new Set<number>();
  for (const [a, b] of spans) {
    for (let k = a; k <= b; k++) crossing.add(k);
  }
  cells.forEach(([x, y], k) => {
    if (!crossing.has(k)) layRoad(site, x, y, kind);
  });
  for (const [a, b] of spans) {
    cross(site, cells.slice(a, b + 1), b + 1 < cells.length ? cells[b + 1] : null, a > 0 ? cells[a - 1] : null);
  }
}

// Water is left to the bridges.
function laySquare(site: Site, x: number, y: number, width: number, kind: string): void {
  const back = floorDiv(width - 1, 2);
  for (let sy = y - back; sy < y - back + width; sy++) {
    for (let sx = x - back; sx < x - back + width; sx++) {
      if (!site.isWater(sx, sy)) layRoad(site, sx, sy, kind);
    }
  }
}

// A stone bridge where a wide road crosses water in a straight line, as route and straight keep it: a piece across the
// road at each cell, its ends on the shore either side and spans between. A piece makes the water under it road, and is
// left out where another piece lies (plan, Part 3, Ruling 6).
function bridge(site: Site, span: readonly Cell[], role: string): void {
  const [width, kind] = ROADS[role];
  const back = floorDiv(width - 1, 2);
  const horizontal = span[0][1] === span[span.length - 1][1];
  const axis = horizontal ? 'horizontal' : 'vertical';
  const along = span.map(([x, y]) => (horizontal ? x : y));
  const lo = Math.min(...along);
  const hi = Math.max(...along);
  span.forEach(([x, y], i) => {
    const tx = horizontal ? x : x - back;
    const ty = horizontal ? y - back : y;
    const tiles = listPieceTiles(site, tx, ty, horizontal, width);
    if (tiles.some(([cx, cy]) => site.bridged[site.toCell(cx, cy)])) return;
    for (const [cx, cy] of tiles) {
      site.bridged[site.toCell(cx, cy)] = 1;
      layRoad(site, cx, cy, kind);
    }
    site.cover('scenery', `bridge_${role}_${axis}_${pickPiece(along[i], lo, hi, BRIDGE_ENDS[axis])}`, tx, ty, true);
  });
}

// Down a column for a road along x, across a row for one along y.
function listPieceTiles(site: Site, tx: number, ty: number, horizontal: boolean, width: number): Cell[] {
  const tiles: Cell[] = [];
  for (let k = 0; k < width; k++) {
    const x = horizontal ? tx : tx + k;
    const y = horizontal ? ty + k : ty;
    if (site.isInside(x, y)) tiles.push([x, y]);
  }
  return tiles;
}

function pickPiece(t: number, lo: number, hi: number, [first, last]: readonly [string, string]): string {
  if (t === lo) return first;
  return t === hi ? last : 'span';
}

// First and last index of each water crossing, widened by a cell at either end. A lane's square is its own tile.
function findWetSpans(site: Site, cells: readonly Cell[], width: number): [number, number][] {
  const spans: [number, number][] = [];
  let i = 0;
  while (i < cells.length) {
    if (!hasWaterInSquare(site, cells[i], width)) {
      i++;
      continue;
    }
    let j = i;
    while (j < cells.length && hasWaterInSquare(site, cells[j], width)) j++;
    spans.push([Math.max(i - 1, 0), Math.min(j, cells.length - 1)]);
    i = j;
  }
  return spans;
}

function hasWaterInSquare(site: Site, [x, y]: Cell, width: number): boolean {
  const back = floorDiv(width - 1, 2);
  for (let sy = y - back; sy < y - back + width; sy++) {
    for (let sx = x - back; sx < x - back + width; sx++) {
      if (site.isWater(sx, sy) && site.computeRoadCost(sx, sy) !== null) return true;
    }
  }
  return false;
}

export function cross(site: Site, span: readonly Cell[], after: Cell | null, before: Cell | null): void {
  for (const [x, y] of span) site.road[site.toCell(x, y)] = 1;
  const [x0, y0] = span[0];
  const [x1, y1] = span[span.length - 1];
  if (y0 !== y1) {
    for (const [x, y] of span) site.kind[site.toCell(x, y)] = 'paving';
    return;
  }
  let a = Math.min(x0, x1);
  let b = Math.max(x0, x1);
  if ((b - a + 1) & 1) {
    const extra = [after, before].find((c) => c !== null && c[1] === y0) ?? null;
    if (extra === null) {
      for (const [x, y] of span) {
        if (site.isWater(x, y)) site.kind[site.toCell(x, y)] = 'paving';
      }
      return;
    }
    a = Math.min(a, extra[0]);
    b = Math.max(b, extra[0]);
  }
  for (let x = a; x <= b; x += 2) site.put('scenery', 'prop_footbridge', x * TILE + TILE, y0 * TILE + TILE - 1, true);
}

export function findRoadEntry(site: Site, side: string, salt: number): Cell | null {
  const span = 'ns'.includes(side) ? site.w : site.h;
  const mid = floorDiv(span, 2) + site.drawBelow(floorDiv(span, 3) + 1, ROUTE, salt) - floorDiv(span, 6);
  for (const off of listNearestFirst(floorDiv(-span, 2), floorDiv(span, 2))) {
    const t = mid + off;
    if (t < 2 || t >= span - 2) continue;
    const [x, y] = findEdgeCell(site, side, t, 0);
    if (site.computeRoadCost(x, y) !== null && !site.isWater(x, y) && !site.isBank(x, y)) return [x, y];
  }
  return null;
}

// The offsets from lo up to hi, nearest zero first and the lower of a tie first.
function listNearestFirst(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let off = lo; off < hi; off++) out.push(off);
  return out.sort((p, q) => Math.abs(p) - Math.abs(q) || p - q);
}

export function listRoadSides(site: Site): string[] {
  const ctx = site.ctx;
  const sides = [...'nesw'].filter((s) => ctx.roads.includes(s) && !ctx.sea.includes(s));
  if (sides.length > 0) return sides;
  const dry = [...'nesw'].filter((s) => !ctx.sea.includes(s));
  return [site.pick(dry.length > 0 ? dry : ['n'], ROUTE, 0)];
}

// Past a wall's ring the nearest road is a main road's end.
export function layRoads(site: Site): void {
  listRoadSides(site).forEach((side, i) => {
    const start = findRoadEntry(site, side, i + 1);
    if (start === null) return;
    const path = findRoute(site, start, INWARD[side], (x, y) => site.road[site.toCell(x, y)] === 1);
    if (path === null) return;
    pave(site, path, 'country');
    site.entries.push({ side, x: start[0], y: start[1] });
  });
}

// Top-left of a cw x ch centre whose surroundings are dry land, nearest the middle.
export function findCentreSpot(site: Site, cw: number, ch: number, above: number, under: number, side: number): Cell {
  const ideal: Cell = [floorDiv(site.w - cw, 2), floorDiv(site.h - ch, 2)];
  let best: [gap: number, x: number, y: number] | null = null;
  for (let y = above; y < site.h - ch - under + 1; y++) {
    for (let x = side; x < site.w - cw - side + 1; x++) {
      const gap = Math.abs(x - ideal[0]) * 2 + Math.abs(y - ideal[1]) * 3;
      if (best !== null && gap >= best[0]) continue;
      if (isAllDry(site, x - side, y - above, x + cw + side, y + ch + under)) best = [gap, x, y];
    }
  }
  return best ? [best[1], best[2]] : ideal;
}

function isAllDry(site: Site, x0: number, y0: number, x1: number, y1: number): boolean {
  for (let cy = y0; cy < y1; cy++) {
    for (let cx = x0; cx < x1; cx++) {
      if (!isDryLand(site, cx, cy)) return false;
    }
  }
  return true;
}

function isDryLand(site: Site, x: number, y: number): boolean {
  if (!site.isInside(x, y)) return false;
  const kind = site.kind[site.toCell(x, y)];
  return OPEN.includes(kind) && !site.isBank(x, y) && (kind !== 'sand' || site.isDesert());
}
