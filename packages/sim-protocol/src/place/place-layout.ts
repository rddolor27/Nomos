import { CROWD_HUES } from '../world-map/world-map.ts';

export { ITEM_GOODS } from './item-goods.ts';

// A zoomed-in place as tools/worldgen/place.py lays it out, with look-only people (owner, 9 October 2026). Built by the
// map worker and drawn by render-gl's place pass.
export const PLACE_TILE_PX = 16;

// Codes of place.py's people; looks are looks.py's 96. place.py draws the first six emotes; speech, music and ball are
// the street's (M3.2), appended so no saved code moves.
export const LOOK_HUES = CROWD_HUES;
export const LOOK_EYES = ['round', 'dot', 'tall', 'wide'] as const;
export const LOOK_PATTERNS = ['plain', 'speckle', 'spots', 'patch'] as const;
export const PLACE_POSES = ['stand', 'walk', 'sit'] as const;
export const PLACE_FACINGS = ['down', 'up', 'left', 'right'] as const;
export const PLACE_EXPRESSIONS = ['neutral', 'happy', 'blink'] as const;
export const PLACE_JOBS = ['police', 'clinic', 'merchant', 'farmer', 'builder'] as const;
export const PLACE_EMOTES = ['heart', 'coin', 'food', 'question', 'sweat', 'sleep', 'speech', 'music', 'ball'] as const;
export const NO_CODE = 255;

// Columns of place.py's Person. x and y are the ground point in art pixels, lift raises a sitter, step is a walker's
// frame. The street's columns (M2.7) are optional, missing reads 0: item is an ITEM_GOODS code, eat is 1 + loop step, and
// indoors people are not drawn.
export interface PlacePeople {
  look: Uint8Array;
  pose: Uint8Array;
  facing: Uint8Array;
  step: Uint8Array;
  expression: Uint8Array;
  job: Uint8Array;
  emote: Uint8Array;
  x: Int32Array;
  y: Int32Array;
  lift: Uint8Array;
  item?: Uint8Array;
  eat?: Uint8Array;
  indoors?: Uint8Array;
}

// frames are "<sheet>/<frame>" keys of the atlas table. A sprite is (frame, anchor x, anchor y). Ground sprites draw over
// tiles sorted by y; standing sprites and people then sort by y and order, sprites first.
export interface PlaceLayout {
  width: number;
  height: number;
  frames: string[];
  tiles: Uint16Array;
  ground: Int32Array;
  standing: Int32Array;
  people: PlacePeople;
}

// Settlement p, or wonder p minus the settlement count, as world.py's place_contexts orders them.
export type PlaceRequest = { type: 'place'; place: number };
// map is the ground as .nmap bytes for an open message (M2.2c), or null for a wonder's vista.
export type PlaceReply = { type: 'place'; place: number; layout: PlaceLayout; map: ArrayBuffer | null; ms: number };
// Unknown index, no world yet, or a failed build.
export type PlaceError = { type: 'place-error'; place: number; message: string };

// Highcourt, the town under the first screen's agents (owner request, 10 October 2026); it needs no world.
export type TownRequest = { type: 'town' };
export type TownReply = { type: 'town'; layout: PlaceLayout; ms: number };
export type TownError = { type: 'town-error'; message: string };

function listBuffers(views: readonly ArrayBufferView[]): ArrayBuffer[] {
  return views.map((view) => view.buffer as ArrayBuffer);
}

// Each column owns its buffer, so each is listed once for transfer.
export function listLayoutBuffers(layout: PlaceLayout): ArrayBuffer[] {
  const p = layout.people;
  return listBuffers([
    layout.tiles,
    layout.ground,
    layout.standing,
    p.look,
    p.pose,
    p.facing,
    p.step,
    p.expression,
    p.job,
    p.emote,
    p.x,
    p.y,
    p.lift,
  ]);
}

export function listPlaceBuffers(layout: PlaceLayout, map: ArrayBuffer | null): ArrayBuffer[] {
  return map ? [...listLayoutBuffers(layout), map] : listLayoutBuffers(layout);
}
