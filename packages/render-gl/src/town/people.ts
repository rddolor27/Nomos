import {
  ACTION_SIT,
  ACTION_TALK,
  ACTION_WALK,
  EMOTE_BALL,
  EMOTE_COIN,
  EMOTE_HEART,
  EMOTE_MUSIC,
  EMOTE_QUESTION,
  EMOTE_SPEECH,
  FACING_DOWN,
  FACING_LEFT,
  FACING_RIGHT,
  FACING_UP,
  SNAPSHOT_BYTES,
  readAction,
  readEating,
  readEmote,
  readFacing,
  readIndoors,
  readItem,
  readLook,
} from '@nomos/sim-protocol';
import { NO_CODE, PLACE_EMOTES, PLACE_EXPRESSIONS, PLACE_FACINGS, PLACE_POSES, type PlacePeople } from '@nomos/sim-protocol/place';
import { JUMP_PX, easePosition } from '../dots/dots.ts';
import type { Retained } from '../renderer/types.ts';

const FLOATS_PER_AGENT = SNAPSHOT_BYTES / Float32Array.BYTES_PER_ELEMENT;
const STAND = PLACE_POSES.indexOf('stand');
const WALK = PLACE_POSES.indexOf('walk');
const SIT = PLACE_POSES.indexOf('sit');
const NEUTRAL = PLACE_EXPRESSIONS.indexOf('neutral');
const DOWN = PLACE_FACINGS.indexOf('down');
const UP = PLACE_FACINGS.indexOf('up');
const LEFT = PLACE_FACINGS.indexOf('left');
const RIGHT = PLACE_FACINGS.indexOf('right');
// log2 of the art px walked per walk frame.
const STRIDE_SHIFT = 3;
// Ticks per step of the eating loop.
const EAT_TICKS = 3;
const EAT_STEP_MASK = 3;
// A walker keeps to one of three lanes (owner request, 12 October 2026): the sim walks a run down its tiles' centre
// line, so a stream would stack. 8 px off it, the outer lanes stand on the edges of the road's 16 px tile.
const LANE_PX = 8;
const LANES = Int8Array.of(-LANE_PX, 0, LANE_PX);
const LANE_COUNT = 3;
const LANE_HASH = 0x9e3779b1;

// The visual word's facing codes run in another order than the place's.
function buildWordFacings(): Uint8Array {
  const table = new Uint8Array(4);
  table[FACING_DOWN] = DOWN;
  table[FACING_LEFT] = LEFT;
  table[FACING_UP] = UP;
  table[FACING_RIGHT] = RIGHT;
  return table;
}

const FACING_OF_WORD = buildWordFacings();

// The word's 5-bit emote ids, 0 for none, run in another order than the place's emotes.
const EMOTE_IDS = 32;
const BUBBLES = [
  [EMOTE_COIN, 'coin'],
  [EMOTE_SPEECH, 'speech'],
  [EMOTE_MUSIC, 'music'],
  [EMOTE_BALL, 'ball'],
  [EMOTE_HEART, 'heart'],
  [EMOTE_QUESTION, 'question'],
] as const;

function buildWordEmotes(): Uint8Array {
  const table = new Uint8Array(EMOTE_IDS).fill(NO_CODE);
  for (const [id, name] of BUBBLES) table[id] = PLACE_EMOTES.indexOf(name);
  return table;
}

const EMOTE_OF_WORD = buildWordEmotes();

function createPeople(count: number): Required<PlacePeople> {
  return {
    look: new Uint8Array(count),
    pose: new Uint8Array(count),
    facing: new Uint8Array(count),
    step: new Uint8Array(count),
    expression: new Uint8Array(count).fill(NEUTRAL),
    job: new Uint8Array(count).fill(NO_CODE),
    emote: new Uint8Array(count).fill(NO_CODE),
    x: new Int32Array(count),
    y: new Int32Array(count),
    lift: new Uint8Array(count),
    item: new Uint8Array(count),
    eat: new Uint8Array(count),
    indoors: new Uint8Array(count),
  };
}


// The sim gives a sitter or chatter a facing of its own, so it doesn't turn to the way it last walked.
function isStoppedByLife(action: number): boolean {
  return action === ACTION_SIT || action === ACTION_TALK;
}

function pickFacing(dx: number, dy: number, jump: boolean, action: number, word: number): number {
  if (jump || isStoppedByLife(action) || (dx === 0 && dy === 0)) return FACING_OF_WORD[readFacing(word)];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? RIGHT : LEFT;
  return dy > 0 ? DOWN : UP;
}

// A sitter needs no lift: its feet stand where a stander's do, even seen from behind (sit_up). A chatter stands.
function pickPose(action: number): number {
  if (action === ACTION_WALK) return WALK;
  return action === ACTION_SIT ? SIT : STAND;
}

// eatStep 0 is not eating. Every carried good shows the same icon, whatever the wallet.
function writeStreet(people: Required<PlacePeople>, i: number, word: number, eatStep: number): void {
  people.emote[i] = EMOTE_OF_WORD[readEmote(word)];
  people.item[i] = readItem(word);
  people.eat[i] = readEating(word) === 1 ? 1 + eatStep : 0;
  people.indoors[i] = readIndoors(word);
}

// The walk frame follows the distance walked. The lane, a hash of the row, shifts across the way faced, so it never
// alters the stride. The multiply and shift pick it from the hash's top 16 bits without a divide.
function writeWalk(people: Required<PlacePeople>, i: number, horizontal: boolean): void {
  const lane = LANES[((Math.imul(i, LANE_HASH) >>> 16) * LANE_COUNT) >>> 16];
  if (horizontal) {
    people.step[i] = (people.x[i] >> STRIDE_SHIFT) & 1;
    people.y[i] += lane;
  } else {
    people.step[i] = (people.y[i] >> STRIDE_SHIFT) & 1;
    people.x[i] += lane;
  }
}

function writePerson(
  people: Required<PlacePeople>,
  i: number,
  cur: Float32Array,
  prev: Float32Array,
  word: number,
  alpha: number,
  eatStep: number,
): void {
  const at = i * FLOATS_PER_AGENT;
  const dx = cur[at] - prev[at];
  const dy = cur[at + 1] - prev[at + 1];
  const jump = Math.abs(dx) > JUMP_PX || Math.abs(dy) > JUMP_PX;
  const x = Math.round(easePosition(prev[at], cur[at], alpha, jump));
  const y = Math.round(easePosition(prev[at + 1], cur[at + 1], alpha, jump));
  const action = readAction(word);
  const facing = pickFacing(dx, dy, jump, action, word);
  people.x[i] = x;
  people.y[i] = y;
  people.look[i] = readLook(word);
  people.pose[i] = pickPose(action);
  people.facing[i] = facing;
  people.step[i] = 0;
  if (action === ACTION_WALK) writeWalk(people, i, facing === LEFT || facing === RIGHT);
  writeStreet(people, i, word, eatStep);
}

// Rewritten every draw from the two latest snapshots (owner request, 10 October 2026). World px are art px, and an
// agent's point is its person's anchor, the ground under its feet.
export class TownPeople {
  // Made again only when the agent count changes, so a draw allocates nothing.
  columns: Required<PlacePeople>;

  constructor() {
    this.columns = createPeople(0);
  }

  // True when the columns were made again, so the place must take them.
  resizeTo(count: number): boolean {
    if (this.columns.x.length === count) return false;
    this.columns = createPeople(count);
    return true;
  }

  // Call resizeTo with the count first.
  write(retained: Retained, alpha: number): void {
    const { slot, count } = retained;
    const cur = retained.floats[slot];
    const prev = retained.floats[slot ^ 1];
    const words = retained.words[slot];
    const eatStep = Math.floor(retained.tick / EAT_TICKS) & EAT_STEP_MASK;
    for (let i = 0; i < count; i++) writePerson(this.columns, i, cur, prev, words[i * FLOATS_PER_AGENT + 2], alpha, eatStep);
  }
}
