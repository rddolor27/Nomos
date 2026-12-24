import type { PlaceContext } from './context.ts';

// Highcourt, every world's place 0, pinned as tools/worldgen/export_map.py pinned it for town.nmap. Its streets are
// rings (M3.1 Part 4, Ruling 8), so retuned style weights never move the first screen.
export const TOWN: PlaceContext = {
  seed: 0xc0ffee42,
  name: 'Highcourt',
  biome: 'grassland',
  temperature: 140,
  moisture: 140,
  tier: 'capital',
  population: 52000,
  sea: '',
  coast: '',
  river: 'ns',
  roads: 'new',
  farmland: '',
  landmarks: ['clock-tower', 'library', 'fountain'],
  wonder: null,
  style: 'rings',
};
