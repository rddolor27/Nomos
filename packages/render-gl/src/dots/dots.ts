import { jobId } from '@nomos/sim-protocol';

export type Role = 'citizen' | 'merchant' | 'police';
export type Shape = 'circle' | 'square' | 'diamond';

// Both painters number roles in this order: the shader's role indices and the baked dot images follow it.
export const ROLES: readonly Role[] = ['citizen', 'merchant', 'police'];

export const ROLE_SHAPE: Record<Role, Shape> = { citizen: 'circle', merchant: 'square', police: 'diamond' };

export const MASK_GROUND = 0;
export const MASK_FILL = 1;
export const MASK_EDGE = 2;

// The word has no teleport bit, so a dot that moves further than this between snapshots shows at once at its new place.
export const JUMP_PX = 16;

const MERCHANT_JOB = jobId('merchant');
const POLICE_JOB = jobId('police');

export function roleOfJob(job: number): Role {
  if (job === MERCHANT_JOB) return 'merchant';
  if (job === POLICE_JOB) return 'police';
  return 'citizen';
}

// GLSL's mix(prev, cur, alpha), or cur after a jump; exact at alpha 0 and 1, where the frames are compared.
export function easePosition(prev: number, cur: number, alpha: number, jump: boolean): number {
  return jump ? cur : prev * (1 - alpha) + cur * alpha;
}

// Round 3 asks for dots at least 5 device pixels across, which zoom 1 gives; the plan caps them at 11.
export function getDotFill(zoom: number): number {
  return Math.min(11, 3 + 2 * zoom);
}

// The circle's "+ half" keeps a 5-pixel circle from collapsing into the diamond.
function isInFill(shape: Shape, dx: number, dy: number, half: number): boolean {
  if (Math.abs(dx) > half || Math.abs(dy) > half) return false;
  if (shape === 'circle') return dx * dx + dy * dy <= half * half + half;
  if (shape === 'diamond') return Math.abs(dx) + Math.abs(dy) <= half;
  return true;
}

function isTouchingFill(mask: Uint8Array, side: number, x: number, y: number): boolean {
  for (let ny = Math.max(0, y - 1); ny <= Math.min(side - 1, y + 1); ny++) {
    for (let nx = Math.max(0, x - 1); nx <= Math.min(side - 1, x + 1); nx++) {
      if (mask[ny * side + nx] === MASK_FILL) return true;
    }
  }
  return false;
}

// (fill + 2)^2 cells, row-major, with a one-cell ring for the edge around the fill.
export function buildDotMask(shape: Shape, fill: number): Uint8Array {
  const side = fill + 2;
  const half = (fill - 1) / 2;
  const centre = half + 1;
  const mask = new Uint8Array(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (isInFill(shape, x - centre, y - centre, half)) mask[y * side + x] = MASK_FILL;
    }
  }
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (mask[y * side + x] === MASK_GROUND && isTouchingFill(mask, side, x, y)) mask[y * side + x] = MASK_EDGE;
    }
  }
  return mask;
}

export function computeDotCentre(world: number, camDev: number, zoom: number): number {
  return Math.floor(world) * zoom + (zoom >> 1) - camDev;
}
