import { readFileSync } from 'node:fs';
import type { Goldens } from './engines/checks.ts';

export function readGoldens(name: string): Goldens {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}
