import { mixToUint32 } from '@nomos/sim-core/kernels';

export type Part = number | ArrayLike<number>;

const FOLD_SEED = 0x57a6e;

// goldens.py's fold: each part's length, then its values, so [1], [2] and [1, 2] differ.
export function foldParts(...parts: Part[]): number {
  let h = mixToUint32(FOLD_SEED);
  for (const part of parts) {
    if (typeof part === 'number') {
      h = mixToUint32(mixToUint32(h ^ 1) ^ part);
      continue;
    }
    h = mixToUint32(h ^ part.length);
    for (let i = 0; i < part.length; i++) h = mixToUint32(h ^ part[i]);
  }
  return h;
}

export function toHex8(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}

export function flattenRows(records: readonly (readonly number[])[]): number[] {
  const out: number[] = [];
  for (const record of records) out.push(...record);
  return out;
}

export function flattenPaths(cellPaths: readonly (readonly number[])[]): number[] {
  const out: number[] = [];
  for (const path of cellPaths) out.push(path.length, ...path);
  return out;
}
