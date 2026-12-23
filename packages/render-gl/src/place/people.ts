import {
  ITEM_GOODS,
  LOOK_EYES,
  LOOK_HUES,
  LOOK_PATTERNS,
  PLACE_EMOTES,
  PLACE_EXPRESSIONS,
  PLACE_FACINGS,
  PLACE_JOBS,
  PLACE_POSES,
} from '@nomos/sim-protocol/place';
import type { AtlasFrame, AtlasPage } from '../map/frames.ts';

export type Frames = AtlasPage['frames'];

// A frame's record: its atlas x, y, w and h, its anchor's x and y, its face offset's x and y (0 where it has none), its hold
// point's x and y, and the x and y of each of its three eating steps. A frame that carries no item has NO_POINT for all eight.
export const FACE_AT = 6;
export const HOLD_AT = 8;
export const EAT_AT = 10;
const EAT_POINTS = 3;
export const RECORD_SHORTS = EAT_AT + 2 * EAT_POINTS;
export const NO_FRAME = -1;
// A hold point can sit a pixel left of its frame, so the smallest short, which none reaches, marks no point.
export const NO_POINT = -32768;

export const HUES = LOOK_HUES.length;
export const EYES = LOOK_EYES.length;
export const FACINGS = PLACE_FACINGS.length;
// stemOf's index runs over every pose, facing and walk step.
export const STEMS = PLACE_POSES.length * FACINGS * 2;
export const CHEWS = 2;

// The carried item's top-left on a frame: its hold point, then its eating steps. A frame with a hold and no steps, such as a
// walking one, repeats the hold for each, so a blob that eats while it walks keeps its item.
function getItemPoints(frame: AtlasFrame): number[] {
  if (!frame.hold) return Array.from({ length: RECORD_SHORTS - HOLD_AT }, () => NO_POINT);
  const steps = frame.eat ?? [frame.hold, frame.hold, frame.hold];
  return [...frame.hold, ...steps.flat()];
}

export function buildFrameRecords(names: readonly string[], frames: Frames): Int16Array {
  const out = new Int16Array(RECORD_SHORTS * names.length);
  names.forEach((name, i) => {
    const frame = frames[name];
    if (!frame) throw new Error(`the atlas has no frame ${name}`);
    const [faceX, faceY] = frame.face ?? [0, 0];
    const record = [frame.x, frame.y, frame.w, frame.h, frame.anchor[0], frame.anchor[1], faceX, faceY, ...getItemPoints(frame)];
    out.set(record, RECORD_SHORTS * i);
  });
  return out;
}

// place.py's stem: walk_<facing>_<step> for a walker, else <pose>_<facing>. A stander's or sitter's step is 0, and any
// other step draws the same frame.
export function stemOf(pose: number, facing: number, step: number): number {
  return (pose * FACINGS + facing) * 2 + step;
}

function getStemName(stem: number): string {
  const pose = PLACE_POSES[Math.floor(stem / (2 * FACINGS))];
  const facing = PLACE_FACINGS[Math.floor(stem / 2) % FACINGS];
  return pose === 'walk' ? `walk_${facing}_${stem % 2}` : `${pose}_${facing}`;
}

function getBodyName(slot: number): string {
  return `characters/blob_${LOOK_HUES[Math.floor(slot / STEMS)]}_${getStemName(slot % STEMS)}`;
}

// looks.py's layers: only the resting faces vary with the eye shape.
function getFaceName(slot: number): string | null {
  const facing = PLACE_FACINGS[slot % FACINGS];
  if (facing === 'up') return null;
  const eyes = LOOK_EYES[Math.floor(slot / FACINGS) % EYES];
  const expression = PLACE_EXPRESSIONS[Math.floor(slot / (FACINGS * EYES))];
  const style = (expression === 'neutral' || expression === 'blink') && eyes !== 'round' ? `-${eyes}` : '';
  return `characters/face_${expression}${style}_${facing}`;
}

function getPatternName(slot: number): string | null {
  const pattern = LOOK_PATTERNS[Math.floor(slot / (HUES * STEMS))];
  const hue = LOOK_HUES[Math.floor(slot / STEMS) % HUES];
  return pattern === 'plain' ? null : `characters/pattern_${pattern}_${hue}_${getStemName(slot % STEMS)}`;
}

function getJobName(slot: number): string {
  return `characters/job_${PLACE_JOBS[Math.floor(slot / STEMS)]}_${getStemName(slot % STEMS)}`;
}

// The two mouths the eating loop alternates; the face is not drawn facing up.
function getChewName(slot: number): string | null {
  const facing = PLACE_FACINGS[slot % FACINGS];
  return facing === 'up' ? null : `characters/face_chew_${Math.floor(slot / FACINGS)}_${facing}`;
}

// Item code 0 carries nothing; code c carries ITEM_GOODS[c - 1].
function carryName(code: number): string | null {
  return code === 0 ? null : `icons/carry_${ITEM_GOODS[code - 1]}`;
}

// Every sprite a person can wear, as frame records with tables of indices into them. Each table holds NO_FRAME where
// the atlas has no sprite, such as for a sitter facing up, or where a person wears none, such as a plain pattern.
export interface PersonFrames {
  readonly records: Int16Array;
  // By hue * STEMS + stem.
  readonly body: Int16Array;
  // By (pattern * HUES + hue) * STEMS + stem.
  readonly pattern: Int16Array;
  // By (expression * EYES + eyes) * FACINGS + facing.
  readonly face: Int16Array;
  // By job * STEMS + stem.
  readonly job: Int16Array;
  readonly emote: Int16Array;
  // By mouth * FACINGS + facing, the chewing face of the eating loop.
  readonly chew: Int16Array;
  // By item code, as the visual word gives it.
  readonly carry: Int16Array;
}

export function buildPersonFrames(frames: Frames): PersonFrames {
  const names: string[] = [];
  function buildFrameTable(size: number, nameOf: (slot: number) => string | null): Int16Array {
    return Int16Array.from({ length: size }, (_, slot) => {
      const name = nameOf(slot);
      if (name === null || !frames[name]) return NO_FRAME;
      names.push(name);
      return names.length - 1;
    });
  }
  const body = buildFrameTable(HUES * STEMS, getBodyName);
  const pattern = buildFrameTable(LOOK_PATTERNS.length * HUES * STEMS, getPatternName);
  const face = buildFrameTable(PLACE_EXPRESSIONS.length * EYES * FACINGS, getFaceName);
  const job = buildFrameTable(PLACE_JOBS.length * STEMS, getJobName);
  const emote = buildFrameTable(PLACE_EMOTES.length, (slot) => `icons/emote_${PLACE_EMOTES[slot]}`);
  const chew = buildFrameTable(CHEWS * FACINGS, getChewName);
  const carry = buildFrameTable(ITEM_GOODS.length + 1, carryName);
  return { records: buildFrameRecords(names, frames), body, pattern, face, job, emote, chew, carry };
}
