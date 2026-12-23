import {
  ACTION_SIT,
  ACTION_TALK,
  ACTIVITY_PLAZA,
  ACTIVITY_VISIT,
  PHASE_BUYING,
  PHASE_COMING,
  PHASE_EATING,
  PHASE_STAYING,
  PHASE_WORKING,
  SITE_GREEN,
  SITE_PLAZA,
  SITE_WATER,
  TICK,
  findCarriedGood,
  type Errands,
  type Life,
  type World,
} from '@nomos/sim-core';
import { SNAPSHOT_BYTES } from '../messages/messages.ts';
import { EMOTE_BALL, EMOTE_COIN, EMOTE_HEART, EMOTE_MUSIC, EMOTE_QUESTION, EMOTE_SPEECH, packVisual } from './visual.ts';

// The street's bits of the visual word (M2.7, M3.2), only for towns with streets, whose unwritten stores would read as
// indoors. Common words are premade: 0.12 to 0.14 ms at 10,000 blobs against 0.22 with a function per bit (Node 24.18.0).
const SNAPSHOT_WORDS = SNAPSHOT_BYTES / Uint32Array.BYTES_PER_ELEMENT;
const INDOORS_WORD = packVisual(0, 0, 0, 0, 0, 0, 1);
const COIN_WORD = packVisual(0, 0, EMOTE_COIN, 0, 0, 0);
// Halted by the sim, so these add to idle. A sitter who chats keeps sitting under its bubble; ACTION_TALK is for a
// chatter on its feet.
const SIT_WORD = packVisual(0, ACTION_SIT, 0, 0, 0, 0);
const TALK_WORD = packVisual(0, ACTION_TALK, EMOTE_SPEECH, 0, 0, 0);
const SIT_TALK_WORD = packVisual(0, ACTION_SIT, EMOTE_SPEECH, 0, 0, 0);
// A visitor at an empty house stands under the question.
const QUESTION_WORD = packVisual(0, 0, EMOTE_QUESTION, 0, 0, 0);

// An outing's sign by site kind: ball at the plaza, music on a green, heart by water.
const SIGN_WORDS = new Uint32Array(SITE_WATER + 1).fill(SIT_WORD);
SIGN_WORDS[SITE_PLAZA] = packVisual(0, ACTION_SIT, EMOTE_BALL, 0, 0, 0);
SIGN_WORDS[SITE_GREEN] = packVisual(0, ACTION_SIT, EMOTE_MUSIC, 0, 0, 0);
SIGN_WORDS[SITE_WATER] = packVisual(0, ACTION_SIT, EMOTE_HEART, 0, 0, 0);
// Shown in windows of 32 ticks, a quarter of the time, staggered by blob.
const SIGN_SHIFT = 5;
const SIGN_STAGGER_MASK = 3;

function packSittingWord(errands: Errands, blob: number, tick: number): number {
  if (errands.activity[blob] === ACTIVITY_VISIT) return QUESTION_WORD;
  if (errands.activity[blob] < ACTIVITY_PLAZA || ((tick >>> SIGN_SHIFT) + blob) & SIGN_STAGGER_MASK) return SIT_WORD;
  return SIGN_WORDS[errands.siteKind[errands.shop[blob]]];
}

// A walker sets off in the step of tick chatUntil, so the chat still shows then. A never-chatted blob has no partner,
// which tells tick 0 from the end of a chat. The blob card asks the same, so it matches the bubble.
export function isChattingAt(life: Life, blob: number, tick: number): boolean {
  return life.chatWith[blob] !== 0 && tick <= life.chatUntil[blob];
}

function packOutdoorsWord(errands: Errands, life: Life, blob: number, phase: number, tick: number): number {
  if (phase === PHASE_BUYING) return COIN_WORD;
  if (phase === PHASE_EATING) return packVisual(0, 0, 0, 0, 0, 0, 0, findCarriedGood(phase, errands.good[blob]), 1);
  if (phase < PHASE_STAYING) return 0;
  if (isChattingAt(life, blob, tick)) return phase === PHASE_STAYING ? SIT_TALK_WORD : TALK_WORD;
  if (phase === PHASE_STAYING) return packSittingWord(errands, blob, tick);
  return phase === PHASE_COMING ? packVisual(0, 0, 0, 0, 0, 0, 0, findCarriedGood(phase, errands.good[blob])) : 0;
}

// Adds to the words the base loop wrote.
export function addStreet(world: World, view: Uint32Array, agents: number): void {
  const { errands, life } = world;
  const tick = world.globals[TICK];
  for (let i = 0; i < agents; i++) {
    const phase = errands.phase[i];
    view[i * SNAPSHOT_WORDS + 2] |= phase <= PHASE_WORKING ? INDOORS_WORD : packOutdoorsWord(errands, life, i, phase, tick);
  }
}
