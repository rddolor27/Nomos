import { NO_CODE, PLACE_FACINGS, PLACE_TILE_PX, type PlaceLayout, type PlacePeople } from '@nomos/sim-protocol/place';
import { MARKER_QUADS, NO_MARK, QUAD_VALUES, RING_BACK, RING_FRONT, RING_REACH } from './marker.ts';
import {
  EAT_AT,
  EYES,
  FACE_AT,
  FACINGS,
  HOLD_AT,
  HUES,
  NO_FRAME,
  NO_POINT,
  RECORD_SHORTS,
  STEMS,
  buildFrameRecords,
  computeStemIndex,
  type Frames,
  type PersonFrames,
} from './people.ts';
import { SOLID_X } from './solid.ts';

// Art-pixel corner, then atlas x, y, w, h.
export const INSTANCE_SHORTS = 6;
// Body, pattern, face, job item, carried item and emote.
const MOST_LAYERS = 6;
const UP = PLACE_FACINGS.indexOf('up');
// placedraw.py's person_layers: an emote sits 7 px right of the anchor and 15 px above the face.
const EMOTE_X = 7;
const EMOTE_Y = -15;
// The eating loop's four steps over the body frame's three; the mouth alternates with the step's low bit. A person's
// eat column is 1 plus the step, so 0 is not eating.
const EAT_POINT = Uint8Array.of(0, 1, 2, 1);
// The highest layer is the bubble, 26 above the blob's anchor (the emote's 15 above the face and its 11 above its own
// anchor). So the ring's front half sorts that far south, and every blob that could cover it has drawn first.
const BUBBLE_TOP = 26;
const FRONT_KEY = BUBBLE_TOP + RING_REACH;
// Past every row, so an undrawn ring stays last.
const NO_KEY = 0x7fffffff;

function putCorner(data: Int16Array, at: number, records: Int16Array, record: number, left: number, top: number): number {
  const r = RECORD_SHORTS * record;
  data[at] = left;
  data[at + 1] = top;
  data[at + 2] = records[r];
  data[at + 3] = records[r + 1];
  data[at + 4] = records[r + 2];
  data[at + 5] = records[r + 3];
  return at + INSTANCE_SHORTS;
}

function putAnchored(data: Int16Array, at: number, records: Int16Array, record: number, x: number, y: number): number {
  const r = RECORD_SHORTS * record;
  return putCorner(data, at, records, record, x - records[r + 4], y - records[r + 5]);
}

function putSolid(data: Int16Array, at: number, left: number, top: number, w: number, h: number, colour: number): number {
  data[at] = left;
  data[at + 1] = top;
  data[at + 2] = SOLID_X;
  data[at + 3] = colour;
  data[at + 4] = w;
  data[at + 5] = h;
  return at + INSTANCE_SHORTS;
}

// The dark edge first, the cream over it.
function putRing(data: Int16Array, at: number, half: Int8Array, x: number, y: number): number {
  for (let q = 0; q < half.length; q += QUAD_VALUES) {
    at = putSolid(data, at, x + half[q], y + half[q + 1], half[q + 2], half[q + 3], half[q + 4]);
  }
  return at;
}

function requireRecord(table: Int16Array, slot: number, what = 'a person in this pose and facing'): number {
  const record = table[slot];
  if (record === NO_FRAME) throw new Error(`the atlas has no sprite for ${what}`);
  return record;
}

// A street column's value for person j, or 0 where the people have no such column.
function readStreetColumn(column: Uint8Array | undefined, j: number): number {
  return column === undefined ? 0 : column[j];
}

// Each tile's anchor is its bottom-centre art pixel, as placedraw.py stamps it.
function putTiles(data: Int16Array, layout: PlaceLayout, records: Int16Array): number {
  let at = 0;
  for (let tile = 0; tile < layout.tiles.length; tile++) {
    const x = (tile % layout.width) * PLACE_TILE_PX + PLACE_TILE_PX / 2;
    const y = Math.floor(tile / layout.width) * PLACE_TILE_PX + PLACE_TILE_PX - 1;
    at = putAnchored(data, at, records, layout.tiles[tile], x, y);
  }
  return at;
}

// Sorted by y, ties kept in layout order, as Python's stable sort leaves them.
function putGround(data: Int16Array, at: number, ground: Int32Array, records: Int16Array): void {
  const rows = Array.from({ length: ground.length / 3 }, (_, i) => i);
  rows.sort((a, b) => ground[3 * a + 2] - ground[3 * b + 2] || a - b);
  for (const i of rows) at = putAnchored(data, at, records, ground[3 * i], ground[3 * i + 1], ground[3 * i + 2]);
}

// Facing up shows none.
function putFace(
  data: Int16Array,
  at: number,
  frames: PersonFrames,
  people: PlacePeople,
  j: number,
  eyes: number,
  x: number,
  y: number,
): number {
  const facing = people.facing[j];
  if (facing === UP) return at;
  const eat = readStreetColumn(people.eat, j);
  const face =
    eat === 0
      ? requireRecord(frames.face, (people.expression[j] * EYES + eyes) * FACINGS + facing)
      : requireRecord(frames.chew, ((eat - 1) & 1) * FACINGS + facing);
  return putAnchored(data, at, frames.records, face, x, y);
}

// Never mirrored. The point is on the body's own canvas. Facing up carries none, nor does a frame with no hold, such as
// a sitter's.
function putItem(
  data: Int16Array,
  at: number,
  frames: PersonFrames,
  people: PlacePeople,
  j: number,
  body: number,
  x: number,
  y: number,
): number {
  const good = readStreetColumn(people.item, j);
  if (good === 0 || people.facing[j] === UP) return at;
  const { records } = frames;
  const eat = readStreetColumn(people.eat, j);
  const b = RECORD_SHORTS * body;
  const from = b + (eat === 0 ? HOLD_AT : EAT_AT + 2 * EAT_POINT[eat - 1]);
  if (records[from] === NO_POINT) return at;
  const left = x - records[b + 4] + records[from];
  const top = y - records[b + 5] + records[from + 1];
  return putCorner(data, at, records, requireRecord(frames.carry, good, 'a carried good'), left, top);
}

function putOverlays(
  data: Int16Array,
  at: number,
  frames: PersonFrames,
  people: PlacePeople,
  j: number,
  body: number,
  eyes: number,
  stem: number,
  x: number,
  y: number,
): number {
  const { records } = frames;
  const faceX = records[RECORD_SHORTS * body + FACE_AT];
  const faceY = records[RECORD_SHORTS * body + FACE_AT + 1];
  at = putFace(data, at, frames, people, j, eyes, x + faceX, y + faceY);
  if (people.job[j] !== NO_CODE) at = putAnchored(data, at, records, requireRecord(frames.job, people.job[j] * STEMS + stem), x, y);
  at = putItem(data, at, frames, people, j, body, x, y);
  if (people.emote[j] !== NO_CODE) at = putAnchored(data, at, records, requireRecord(frames.emote, people.emote[j]), x + EMOTE_X, y + faceY + EMOTE_Y);
  return at;
}

// looks.py's layers, then placedraw.py's person_layers, with the carried item after the job item. A look is hue
// look % 6, eyes floor(look / 6) % 4 and pattern floor(look / 24).
export function putPerson(data: Int16Array, at: number, frames: PersonFrames, people: PlacePeople, j: number): number {
  if (readStreetColumn(people.indoors, j) === 1) return at;
  const look = people.look[j];
  const hue = look % HUES;
  const pattern = Math.floor(look / (HUES * EYES));
  const stem = computeStemIndex(people.pose[j], people.facing[j], people.step[j]);
  const x = people.x[j];
  const y = people.y[j] - people.lift[j];
  const body = requireRecord(frames.body, hue * STEMS + stem);
  at = putAnchored(data, at, frames.records, body, x, y);
  if (pattern !== 0) at = putAnchored(data, at, frames.records, requireRecord(frames.pattern, (pattern * HUES + hue) * STEMS + stem), x, y);
  return putOverlays(data, at, frames, people, j, body, Math.floor(look / HUES) % EYES, stem, x, y);
}

// Insertion sort by (y, index): in place, stable, and near linear when people moved little.
function sortByRow(order: Int32Array, keys: Int32Array): void {
  for (let i = 1; i < order.length; i++) {
    const item = order[i];
    const key = keys[item];
    let k = i - 1;
    while (k >= 0 && (keys[order[k]] > key || (keys[order[k]] === key && order[k] > item))) {
      order[k + 1] = order[k];
      k--;
    }
    order[k + 1] = item;
  }
}

// placedraw.py's order: tiles row by row and ground sprites by y, which never change, then standing sprites and
// people by y then index, standing first. pack() sorts and rewrites only that last part.
//
// The ring's back half goes just before its blob, so the body covers it; its front half is an item of its own,
// FRONT_KEY rows south, after every blob that could hide it.
export class PlaceSprites {
  // In art px.
  readonly width: number;
  readonly height: number;
  // Room for every person wearing all six layers and for one ring.
  readonly data: Int16Array;
  readonly fixed: number;
  private drawn: number;
  // The person in the selection ring, or NO_MARK.
  private marked: number;
  private readonly records: Int16Array;
  private readonly standing: Int32Array;
  private readonly people: PlacePeople;
  private readonly frames: PersonFrames;
  // Items are the standing sprites, then the people from firstPerson, then the ring's front half at ringItem.
  private readonly firstPerson: number;
  private readonly ringItem: number;
  private readonly order: Int32Array;
  private readonly keys: Int32Array;

  constructor(layout: PlaceLayout, frames: Frames, people: PersonFrames) {
    this.width = layout.width * PLACE_TILE_PX;
    this.height = layout.height * PLACE_TILE_PX;
    this.firstPerson = layout.standing.length / 3;
    this.ringItem = this.firstPerson + layout.people.y.length;
    this.records = buildFrameRecords(layout.frames, frames);
    this.standing = layout.standing;
    this.people = layout.people;
    this.frames = people;
    this.fixed = layout.tiles.length + layout.ground.length / 3;
    this.data = new Int16Array(INSTANCE_SHORTS * (this.fixed + this.firstPerson + MOST_LAYERS * layout.people.y.length + MARKER_QUADS));
    putGround(this.data, putTiles(this.data, layout, this.records), layout.ground, this.records);
    this.order = Int32Array.from({ length: this.ringItem + 1 }, (_, i) => i);
    this.keys = new Int32Array(this.ringItem + 1);
    for (let i = 0; i < this.firstPerson; i++) this.keys[i] = layout.standing[3 * i + 2];
    this.drawn = this.fixed;
    this.marked = NO_MARK;
  }

  get count(): number {
    return this.drawn;
  }

  // Takes effect at the next pack. A person who is indoors or not in the place gets no ring.
  mark(person: number): void {
    this.marked = person;
  }

  pack(): void {
    const { firstPerson, ringItem, standing, people, keys, order } = this;
    const ring = this.findRingedPerson();
    for (let j = 0; j < people.y.length; j++) keys[firstPerson + j] = people.y[j];
    keys[ringItem] = ring === NO_MARK ? NO_KEY : people.y[ring] + FRONT_KEY;
    sortByRow(order, keys);
    let at = INSTANCE_SHORTS * this.fixed;
    for (let i = 0; i < order.length; i++) {
      const item = order[i];
      if (item < firstPerson) {
        at = putAnchored(this.data, at, this.records, standing[3 * item], standing[3 * item + 1], standing[3 * item + 2]);
      } else if (item < ringItem) {
        const j = item - firstPerson;
        if (j === ring) at = putRing(this.data, at, RING_BACK, people.x[j], people.y[j]);
        at = putPerson(this.data, at, this.frames, people, j);
      } else if (ring !== NO_MARK) {
        at = putRing(this.data, at, RING_FRONT, people.x[ring], people.y[ring]);
      }
    }
    this.drawn = at / INSTANCE_SHORTS;
  }

  private findRingedPerson(): number {
    const person = this.marked;
    return person >= 0 && person < this.people.y.length && readStreetColumn(this.people.indoors, person) === 0 ? person : NO_MARK;
  }
}
