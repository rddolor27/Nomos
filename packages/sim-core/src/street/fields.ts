import type { Ground } from '../world/ground.ts';

export const DIRECTIONS = 8;
export const CELL_DX = new Int8Array([0, -1, -1, -1, 0, 1, 1, 1]);
export const CELL_DY = new Int8Array([1, 1, 0, -1, -1, -1, 0, 1]);
const BACK = new Uint8Array([16, 32, 64, 128, 1, 2, 4, 8]);

// A capital's or city's 176 x 112 district is the largest ground (worldgen's place/build.ts and trades.ts).
export const MAX_FIELD_CELLS = 176 * 112;
export const MAX_PREMISES = 22;
export const MAX_SITES = 32;
export const FIELD_BYTES = MAX_FIELD_CELLS * MAX_SITES;
const MAX_SIDE = 256;

// A field byte holds a bit for every step k closing on the door, so every equally short way is kept.
export const AT_DOOR = 0;
export const UNREACHED = 255;
const UNSEEN = 0xffff;

const queue = new Uint16Array(MAX_FIELD_CELLS);
const distance = new Uint16Array(MAX_FIELD_CELLS);
const openSteps = new Uint8Array(MAX_FIELD_CELLS);
// A table read here: a multiply made the flood take twice as long.
const cellStep = new Int32Array(DIRECTIONS);

export function computeCellStep(k: number, width: number): number {
  return CELL_DY[k] * width + CELL_DX[k];
}

// Never in a tick. A diagonal costs 2, tying with its staircases so runs can go straight: at cost 1, 520 of
// Highcourt's 8,250 home-to-premises ways needed over 16 runs, up to 28.
export function buildFields(ground: Ground, doors: Int32Array, out: Uint8Array): void {
  const count = doors.length;
  if (count === 0) return;
  requireFields(ground, doors, out.length);
  const { width, height } = ground;
  const cells = width * height;
  markOpenSteps(ground.walk, width, height);
  for (let k = 0; k < DIRECTIONS; k++) cellStep[k] = computeCellStep(k, width);
  for (let p = 0; p < count; p++) flood(doors[p], cells, out, p * cells);
}

// Throws what buildFields would before writing, so a switch can refuse a town before folding the live one (M2.7 Task 3).
export function requireFields(ground: Ground, doors: Int32Array, room: number): void {
  const { width, height } = ground;
  requireRoom(width, height, doors.length, room);
  if (doors.length > MAX_SITES) {
    throw new RangeError(`${doors.length} sites are past the ${MAX_SITES} a layout reserves`);
  }
  for (let p = 0; p < doors.length; p++) requireDoor(doors[p], width * height, p);
}

function requireRoom(width: number, height: number, count: number, room: number): void {
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_FIELD_CELLS) {
    throw new RangeError(`a ${width} x ${height} ground is past the ${MAX_SIDE} per side and ${MAX_FIELD_CELLS} cells a field holds`);
  }
  if (count * width * height > room) {
    throw new RangeError(`${count} fields of ${width * height} cells need ${count * width * height} bytes, and the layout has ${room}`);
  }
}

function requireDoor(door: number, cells: number, premises: number): void {
  if (door < 0 || door >= cells) throw new RangeError(`premises ${premises} has its door at cell ${door}, outside ${cells} cells`);
}

function markOpenSteps(walk: Uint8Array, width: number, height: number): void {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = y * width + x;
      openSteps[cell] = walk[cell] === 0 ? 0 : findOpenStepsFrom(walk, width, height, x, y);
    }
  }
}

function findOpenStepsFrom(walk: Uint8Array, width: number, height: number, x: number, y: number): number {
  let steps = 0;
  for (let k = 0; k < DIRECTIONS; k++) if (canStep(walk, width, height, x, y, k)) steps |= 1 << k;
  return steps;
}

function canStep(walk: Uint8Array, width: number, height: number, x: number, y: number, k: number): boolean {
  const nx = x + CELL_DX[k];
  const ny = y + CELL_DY[k];
  if (nx < 0 || ny < 0 || nx >= width || ny >= height || walk[ny * width + nx] === 0) return false;
  return nx === x || ny === y || (walk[y * width + nx] !== 0 && walk[ny * width + x] !== 0);
}

// Floods in orthogonal layers, keeping every step back a layer. When a cell is dequeued the layers two in are complete, so
// an open diagonal to them is a shortest way too.
function flood(door: number, cells: number, out: Uint8Array, first: number): void {
  out.fill(UNREACHED, first, first + cells);
  distance.fill(UNSEEN, 0, cells);
  out[first + door] = AT_DOOR;
  distance[door] = 0;
  queue[0] = door;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const cell = queue[head++];
    const depth = distance[cell];
    const open = openSteps[cell];
    for (let k = 0; k < DIRECTIONS; k += 2) {
      if (((open >> k) & 1) === 0) continue;
      const beyond = cell + cellStep[k];
      const seen = distance[beyond];
      if (seen === UNSEEN) {
        distance[beyond] = depth + 1;
        queue[tail++] = beyond;
        out[first + beyond] = BACK[k];
      } else if (seen === depth + 1) {
        out[first + beyond] |= BACK[k];
      }
    }
    for (let k = 1; k < DIRECTIONS; k += 2) {
      if (((open >> k) & 1) === 1 && distance[cell + cellStep[k]] + 2 === depth) out[first + cell] |= 1 << k;
    }
  }
}
