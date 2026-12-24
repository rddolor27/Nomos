import { BIOME_NAMES, LANDMARK_NAMES, TIER_NAMES, WONDER_NAMES } from '@nomos/sim-protocol/world-map';
import type { MapView } from './camera.ts';

export interface AtlasFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  anchor: [number, number];
  // Body frames only: where the place pass draws the face and emote.
  face?: [number, number];
  // hold is the carried item's top-left pixel and eat its three eating steps; only a standing frame has eat.
  hold?: [number, number];
  eat?: [[number, number], [number, number], [number, number]];
}

// Frames are keyed "<sheet>/<frame>" and found by name, never by atlas index (R9).
export interface AtlasPage {
  image: ImageBitmap;
  frames: Readonly<Record<string, AtlasFrame>>;
}

export function getTilePx(view: MapView): number {
  return view === 'region' ? 16 : 8;
}

// Mirrors mapdraw.py's _tile.
export function getTileFrame(biome: number, variant: number, view: MapView): string {
  const name = BIOME_NAMES[biome];
  const px = getTilePx(view);
  if (name === 'ocean' || name === 'lake') return `map/map${px}_water_0`;
  if (name === 'peak') return `map/map${px}_mountain`;
  if (name === 'grassland' || name === 'farmland') return `map/map${px}_${name}_${variant & 1}`;
  return `map/map${px}_${name}`;
}

// Mirrors mapdraw.py's _overlays.
export function getPeakFrame(biome: number, variant: number, view: MapView): string | null {
  const name = BIOME_NAMES[biome];
  if (name === 'peak') return `map/map${getTilePx(view)}_peak`;
  return name === 'mountain' && view === 'region' && (variant & 2) !== 0 ? 'map/map16_peak-low' : null;
}

// mapdraw.py's _settlement_frame (M3.1's Part 3, Ruling 12).
export function getSettlementFrame(tier: number, view: MapView): string {
  const name = TIER_NAMES[tier];
  if (name === 'capital' || name === 'city') return `map/map${getTilePx(view)}_settlement_${name}-walled`;
  if (name === 'town') return `map/map${getTilePx(view)}_settlement_town-palisade`;
  return `map/settlement_${name}`;
}

export function getWonderFrame(kind: number, view: MapView): string {
  return `wonders/map${getTilePx(view)}_wonder_${WONDER_NAMES[kind]}`;
}

export function getLandmarkFrame(kind: number, view: MapView): string {
  return `landmarks/map${getTilePx(view)}_landmark_${LANDMARK_NAMES[kind]}`;
}

async function fetchOk(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

// tools/atlas writes map.json and map.webp beside the town atlas.
export async function loadAtlasPage(jsonUrl: string, imageUrl: string): Promise<AtlasPage> {
  const [index, pixels] = await Promise.all([
    fetchOk(jsonUrl).then((response) => response.json() as Promise<{ frames: Record<string, AtlasFrame> }>),
    fetchOk(imageUrl).then((response) => response.blob()),
  ]);
  return { image: await createImageBitmap(pixels), frames: index.frames };
}
