import { SITE_GREEN, SITE_PLAZA, SITE_WATER } from '@nomos/sim-core/kernels';
import { ENTITY_GREEN, ENTITY_PLAZA, WALK_BLOCKED, WALK_OPEN, type MapEntity, type MapV1 } from './map.ts';

// Where blobs go for their own sake (M3.2 Ruling 5). A leisure site is a ShopSite that sells nothing, listed after the
// premises.
export const WATER_SITES = 3;
// Walking tiles between water edges, so each is a place of its own.
export const WATER_APART = 12;
const WATER_KIND = 'water';
const STEPS: readonly (readonly [number, number])[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

export interface LeisureSite {
  kind: number;
  // The tile its field floods from.
  doorX: number;
  doorY: number;
  // Ground for the spots people stand on; a water edge is one tile.
  x: number;
  y: number;
  w: number;
  h: number;
  goods: 0;
  stall: false;
}

function buildSite(kind: number, { doorX, doorY, x, y, w, h }: Pick<MapEntity, 'doorX' | 'doorY' | 'x' | 'y' | 'w' | 'h'>): LeisureSite {
  return { kind, doorX, doorY, x, y, w, h, goods: 0, stall: false };
}

// 1 in each cell reachable from `start`. Four steps reach what eight do, since a diagonal needs both passed cells open.
function findReachableCells(map: MapV1, start: number): Uint8Array {
  const { width, height, walk } = map;
  const reach = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let tail = 0;
  reach[start] = 1;
  queue[tail++] = start;
  for (let head = 0; head < tail; head++) {
    const x = queue[head] % width;
    const y = (queue[head] - x) / width;
    for (const [dx, dy] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (reach[next] === 1 || walk[next] === WALK_BLOCKED) continue;
      reach[next] = 1;
      queue[tail++] = next;
    }
  }
  return reach;
}

function isTouchingWater(map: MapV1, water: number, cell: number): boolean {
  const { width, height, terrain } = map;
  const x = cell % width;
  const y = (cell - x) / width;
  return STEPS.some(([dx, dy]) => {
    const nx = x + dx;
    const ny = y + dy;
    return nx >= 0 && ny >= 0 && nx < width && ny < height && terrain[ny * width + nx] === water;
  });
}

// A bank beside water, not a road, door or bridge.
function listBanks(map: MapV1, reach: Uint8Array): number[] {
  const water = map.kinds.findIndex((kind) => kind.name === WATER_KIND);
  const banks: number[] = [];
  if (water < 0) return banks;
  for (let cell = 0; cell < map.width * map.height; cell++) {
    if (reach[cell] === 1 && map.walk[cell] === WALK_OPEN && isTouchingWater(map, water, cell)) banks.push(cell);
  }
  return banks;
}

function measureDistance(width: number, a: number, b: number): number {
  const ax = a % width;
  const bx = b % width;
  return Math.abs(ax - bx) + Math.abs((a - ax) / width - (b - bx) / width);
}

// Nearest the plaza first, at least WATER_APART apart, reading order at a tie.
function pickWaterEdges(map: MapV1, reach: Uint8Array, plazaDoor: number): LeisureSite[] {
  const banks = listBanks(map, reach);
  const chosen: number[] = [];
  while (chosen.length < WATER_SITES) {
    let best = -1;
    let bestCost = Number.MAX_SAFE_INTEGER;
    for (const bank of banks) {
      const cost = measureDistance(map.width, bank, plazaDoor);
      if (cost >= bestCost || chosen.some((other) => measureDistance(map.width, bank, other) < WATER_APART)) continue;
      best = bank;
      bestCost = cost;
    }
    if (best < 0) break;
    chosen.push(best);
  }
  return chosen.map((cell) => {
    const x = cell % map.width;
    const y = (cell - x) / map.width;
    return buildSite(SITE_WATER, { doorX: x, doorY: y, x, y, w: 1, h: 1 });
  });
}

// Only what the plaza can walk to, ordered plaza, greens, water edges; none without a plaza.
export function listLeisureSites(map: MapV1): LeisureSite[] {
  const plaza = map.entities.find((entity) => entity.kind === ENTITY_PLAZA);
  if (plaza === undefined) return [];
  const plazaDoor = plaza.doorY * map.width + plaza.doorX;
  const reach = findReachableCells(map, plazaDoor);
  const sites = [buildSite(SITE_PLAZA, plaza)];
  for (const entity of map.entities) {
    if (entity.kind === ENTITY_GREEN && reach[entity.doorY * map.width + entity.doorX] === 1) sites.push(buildSite(SITE_GREEN, entity));
  }
  return sites.concat(pickWaterEdges(map, reach, plazaDoor));
}
