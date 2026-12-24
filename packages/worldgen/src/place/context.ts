export type Style = 'rings' | 'winding' | 'grid';

// tools/worldgen/model.py's PlaceContext, field for field in its order, except style, which only Highcourt sets.
// Sides are letters from 'nesw', and seed is the place's own, draw(world seed, PLACE, ...).
export interface PlaceContext {
  seed: number;
  name: string;
  biome: string;
  temperature: number;
  moisture: number;
  tier: string | null;
  population: number;
  sea: string;
  coast: string;
  river: string;
  roads: string;
  farmland: string;
  landmarks: string[];
  wonder: string | null;
  style?: Style;
}
