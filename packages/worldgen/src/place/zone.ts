import type { Site } from './site.ts';

export type Zone = 'centre' | 'rim' | 'outside' | 'open';

// M3.1's Part 3, Task 13.
export function findZone(site: Site, x: number, y: number): Zone {
  const { wall, cx, cy } = site;
  if (wall === null) return 'open';
  if (!wall.contains(x, y)) return 'outside';
  return wall.contains(2 * x - cx, 2 * y - cy) ? 'centre' : 'rim';
}
