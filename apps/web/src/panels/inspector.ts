import { buildPersonName } from '@nomos/sim-culture';
import {
  ACTION_IDLE,
  ACTION_NAMES,
  ACTION_WALK,
  ACTIVITY_DOORSTEP,
  ACTIVITY_EAT,
  ACTIVITY_FETCH,
  ACTIVITY_GREEN,
  ACTIVITY_PLAZA,
  ACTIVITY_SLEEP,
  ACTIVITY_STAY,
  ACTIVITY_VISIT,
  ACTIVITY_WORK,
  GOOD_NAMES,
  MAX_LEVEL,
  NO_ACTIVITY,
  PHASE_ASLEEP,
  PHASE_COMING,
  PHASE_GOING,
  PHASE_LEAVING,
  PHASE_STAYING,
  type AppMessage,
  type Friend,
  type Purchase,
  type WorkerMessage,
} from '@nomos/sim-protocol';
import { LOOK_EYES, LOOK_HUES, LOOK_PATTERNS } from '@nomos/sim-protocol/place';
import type { App } from '../app/app.ts';
import { BlobModal, type BlobCard, type CardRow, type Need } from './blob-modal.ts';
import { formatCount } from './hud.ts';
import { getShopName } from './shop-name.ts';

type Inspected = Extract<WorkerMessage, { type: 'inspected' }>;

const NO_BLOB = 'No blob here';
const BLOB_GONE = 'That blob is gone';
const CENTS_PER_UNIT = 100;
// An open card asks for its blob again about once a second, so what it is doing changes as the town runs (owner, 11 October
// 2026).
const REFRESH_MS = 1000;
const NO_ROW = -1;
// What a blob is doing in a town that wanders, by its action code; a code with no words shows the sim's name for it.
const DOING = new Map<number, string>([
  [ACTION_IDLE, 'Idle'],
  [ACTION_WALK, 'Walking'],
]);
// What a blob of a town with streets is doing (M3.2 Task 6), by its activity: where its trip goes, and where it stands when it is
// not on the way. An activity with no words yet reads as out and about. A visitor names its host only on the way there and at the
// door, so on the way home a visit is "a visit".
const TRIP_TO = new Map<number, string>([
  [ACTIVITY_WORK, 'work'],
  [ACTIVITY_FETCH, 'the shops'],
  [ACTIVITY_PLAZA, 'the plaza'],
  [ACTIVITY_GREEN, 'the green'],
  [ACTIVITY_VISIT, 'a visit'],
]);
const TRIP_VERB = new Map<number, string>([
  [PHASE_LEAVING, 'About to go to'],
  [PHASE_GOING, 'Walking to'],
  [PHASE_COMING, 'Walking home from'],
]);
const STANDING_AT = new Map<number, string>([
  [ACTIVITY_SLEEP, 'Asleep'],
  [ACTIVITY_WORK, 'At work'],
  [ACTIVITY_FETCH, 'Buying at the shops'],
  [ACTIVITY_EAT, 'Eating on the doorstep'],
  [ACTIVITY_STAY, 'Staying in'],
  [ACTIVITY_DOORSTEP, 'On the doorstep'],
  [ACTIVITY_PLAZA, 'At the plaza'],
  [ACTIVITY_GREEN, 'On the green'],
]);
// By need, in the sim's order: how the card names it, how a blob feels when it is high, and what it wants.
const NEED_WORDS = [
  ['hunger', 'Hungry', 'food'],
  ['rest', 'Tired', 'rest'],
  ['fun', 'Bored', 'fun'],
  ['company', 'Lonely', 'company'],
] as const;
// A need is felt past three fifths of its range.
const FELT_LEVEL = (MAX_LEVEL * 3) / 5;
// A trait byte's words for its low third and its high third; the middle third is average and says nothing.
const TRAIT_WORDS = [
  ['reserved', 'sociable'],
  ['out and about', 'a homebody'],
  ['settled', 'restless'],
] as const;
const LOW_TRAIT = 86;
const HIGH_TRAIT = 171;

// Whole cents split by integer maths, so every balance below 2^53 prints exactly; digits are grouped as the HUD groups
// them, since a first Intl formatter costs about 100 ms on a phone.
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const units = Math.floor(abs / CENTS_PER_UNIT);
  const rest = abs - units * CENTS_PER_UNIT;
  return `${sign}${formatCount(units)}.${String(rest).padStart(2, '0')}`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// A look is hue look % 6, eyes floor(look / 6) % 4 and pattern floor(look / 24), named as the sprite tools name them
// (place-layout.ts).
function describeLook(look: number): string {
  const hue = LOOK_HUES[look % LOOK_HUES.length];
  const eyes = LOOK_EYES[Math.floor(look / LOOK_HUES.length) % LOOK_EYES.length];
  const pattern = LOOK_PATTERNS[Math.floor(look / (LOOK_HUES.length * LOOK_EYES.length))];
  return `${capitalise(hue)} body, ${eyes} eyes, ${pattern} pattern`;
}

function describeHousemates(members: readonly number[]): string {
  return members.length === 0 ? 'No one' : members.map((nameKey) => buildPersonName(nameKey)).join(', ');
}

// The worker sends the friends strongest first, at most three.
function listFriendNames(friends: readonly Friend[]): string {
  return friends.length === 0 ? 'No friends yet' : friends.map(({ nameKey }) => buildPersonName(nameKey)).join(', ');
}

// What the economy day sold the blob today, food first, each as the good and the shop it came from. The day sells in its first
// 20 ticks, so a card opened in them may hold only some of it.
function describePurchases(bought: readonly Purchase[]): string {
  if (bought.length === 0) return 'Nothing yet';
  return capitalise(bought.map(({ good, firm }) => `${GOOD_NAMES[good].toLowerCase()} at ${getShopName(good, firm)}`).join(', '));
}

// A visitor holds its host from setting off until it starts home, so these are its four phases: about to go, on the way, indoors with
// the friend, and at the door of a house with nobody home.
function visitDoing({ phase, hostKey }: Inspected): string {
  const host = buildPersonName(hostKey);
  if (phase === PHASE_ASLEEP) return `Visiting ${host}`;
  if (phase === PHASE_STAYING) return `At ${host}'s door: nobody home`;
  return `${TRIP_VERB.get(phase) ?? 'Going to'} ${host}'s`;
}

// What a blob of a town with streets is doing and why. A chat names its partner; a visit names its host; a trip says where it goes
// or where it comes home from; a free-time stay says which need sent the blob there, as the life system recorded it (the need + 1).
function describeStreetActivity(reply: Inspected): string {
  const { activity, phase, reason } = reply;
  if (reply.partner >= 0) return `Chatting with ${buildPersonName(reply.partnerKey)}`;
  if (reply.host >= 0) return visitDoing(reply);
  const verb = TRIP_VERB.get(phase);
  if (verb !== undefined) return `${verb} ${TRIP_TO.get(activity) ?? 'somewhere'}`;
  const standing = STANDING_AT.get(activity) ?? 'Out and about';
  return activity >= ACTIVITY_STAY && reason > 0 ? `${standing}: wants ${NEED_WORDS[reason - 1][2]}` : standing;
}

function describeActivity(reply: Inspected): string {
  if (reply.activity !== NO_ACTIVITY) return describeStreetActivity(reply);
  return DOING.get(reply.action) ?? capitalise(ACTION_NAMES[reply.action]);
}

// The strongest need, the first at a tie, if it is felt.
function describeFeeling(needs: readonly number[]): string {
  const strongest = needs.reduce((best, level, need) => (level > needs[best] ? need : best), 0);
  return needs[strongest] > FELT_LEVEL ? NEED_WORDS[strongest][1] : 'Content';
}

function needLevels(needs: readonly number[]): Need[] {
  return needs.map((level, need) => ({ name: capitalise(NEED_WORDS[need][0]), percent: Math.round((level * 100) / MAX_LEVEL) }));
}

function describePersonality(traits: readonly number[]): string {
  const words: string[] = [];
  traits.forEach((level, trait) => {
    if (level < LOW_TRAIT) words.push(TRAIT_WORDS[trait][0]);
    else if (level >= HIGH_TRAIT) words.push(TRAIT_WORDS[trait][1]);
  });
  return capitalise(words.length === 0 ? 'easygoing' : words.join(', '));
}

// A blob's feeling, needs and personality are for a town with streets only: a town that wanders has none to show.
function hasLife(reply: Inspected): boolean {
  return reply.activity !== NO_ACTIVITY;
}

// Friendship is for a town with streets as well: the friends are made in its chats and visits.
function buildFriendRows(reply: Inspected): CardRow[] {
  return hasLife(reply) ? [['Friends', listFriendNames(reply.friends)]] : [];
}

function buildNowRows(reply: Inspected): CardRow[] {
  const rows: CardRow[] = [['Doing', describeActivity(reply)]];
  if (hasLife(reply)) rows.push(['Feeling', describeFeeling(reply.needs)]);
  return rows;
}

function workRows(reply: Inspected): CardRow[] {
  const { employer } = reply;
  return [
    ['Job', employer < 0 ? 'Out of work' : `Works at ${getShopName(reply.employerGood, employer)}`],
    ['Pay', employer < 0 ? 'None' : `${formatCents(reply.wage)} a month`],
  ];
}

export function buildBlobCard(reply: Inspected): BlobCard {
  return {
    name: buildPersonName(reply.nameKey),
    look: reply.look,
    now: buildNowRows(reply),
    needs: hasLife(reply) ? needLevels(reply.needs) : [],
    personality: hasLife(reply) ? describePersonality(reply.traits) : '',
    facts: [
      ...workRows(reply),
      ['Wallet', formatCents(reply.cents)],
      ['Home', reply.home < 0 ? 'No home' : `House ${reply.home + 1}`],
      ['Lives with', describeHousemates(reply.members)],
      ...buildFriendRows(reply),
    ],
    more: [
      ['Bought today', describePurchases(reply.bought)],
      ['Look', describeLook(reply.look)],
    ],
  };
}

// The only module that imports sim-culture, and it loads on demand, so names and their word table never reach the
// first load; a blob's name, work, pay and wallet show nowhere else (R8, content rule 5, M2.2b ruling 4). Made once, at
// the first inspect. A blob found opens its card; a click that finds none says so in a short line, and leaves the card.
// An open card asks the worker for its blob again by its row, and updates only from an answer for that row.
export class Inspector {
  private readonly app: App;
  private readonly line: HTMLElement;
  private readonly modal: BlobModal;
  // Whether each request not yet answered is a refresh, oldest first, since the worker answers in the order it was asked.
  private readonly asked: boolean[];
  // The row of the blob the card shows.
  private shown: number;

  constructor(hud: HTMLElement, view: HTMLElement, app: App) {
    this.app = app;
    this.line = hud.ownerDocument.createElement('p');
    this.line.id = 'inspector';
    this.line.setAttribute('aria-live', 'polite');
    hud.append(this.line);
    this.modal = new BlobModal(view);
    this.asked = [];
    this.shown = NO_ROW;
    app.worker.addEventListener('message', this.onMessage.bind(this));
    // The card shuts its dialog from its own Close button and from Escape without telling this panel, so the Town skin's ring comes
    // off when the dialog says it closed. The event does not bubble, so it is caught on its way down.
    view.addEventListener('close', () => app.select(NO_ROW), true);
    setInterval(this.refresh.bind(this), REFRESH_MS);
  }

  // The blob nearest a world point.
  inspectPoint(x: number, y: number): void {
    this.send({ type: 'inspect', x, y }, false);
  }

  private send(message: AppMessage, refresh: boolean): void {
    this.asked.push(refresh);
    this.app.worker.postMessage(message);
  }

  // From the moment open is sent a query would be answered for the new town's rows, so none goes until it has landed, and
  // none queues behind another that is waiting.
  private refresh(): void {
    if (!this.modal.isOpen || this.app.opening || this.asked.length > 0) return;
    this.send({ type: 'inspectAgent', agent: this.shown }, true);
  }

  private onMessage({ data }: MessageEvent<WorkerMessage>): void {
    // Whatever town opened, the card's row means another blob now, so the card goes.
    if (data.type === 'opened') this.modal.close();
    else if (data.type === 'inspected') this.handleReply(data, this.asked.shift() === true);
  }

  private handleReply(reply: Inspected, refresh: boolean): void {
    if (refresh) this.handleRefreshReply(reply);
    else this.handleClickReply(reply);
  }

  private handleClickReply(reply: Inspected): void {
    const found = reply.agent >= 0;
    this.line.textContent = found ? '' : NO_BLOB;
    if (!found) return;
    this.shown = reply.agent;
    this.modal.show(buildBlobCard(reply));
    // The Town skin rings this blob for as long as its card is open.
    this.app.select(reply.agent);
  }

  // Only the card's own row updates it, and a row the town no longer holds closes it.
  private handleRefreshReply(reply: Inspected): void {
    if (!this.modal.isOpen) return;
    if (reply.agent === this.shown) {
      this.modal.show(buildBlobCard(reply));
    } else if (reply.agent < 0) {
      this.modal.close();
      this.line.textContent = BLOB_GONE;
    }
  }
}

export function mountInspector(hud: HTMLElement, view: HTMLElement, app: App): Inspector {
  return new Inspector(hud, view, app);
}
