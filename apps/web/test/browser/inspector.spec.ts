import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import {
  ACTION_WALK,
  SUBPIXELS,
  TIER_AGENTS,
  TILE_PX,
  createStandInTown,
  firstMemberOf,
  householdOf,
  nearestAgent,
  step,
} from '@nomos/sim-core';
import { personName } from '@nomos/sim-culture';
import { parseMap } from '@nomos/sim-protocol';
import type { Locator, Page } from 'playwright/test';
import { expect, test } from '../../../../packages/render-gl/test/browser/scale.ts';
import { WEB } from './web.ts';

test.use({ baseURL: WEB });

const TOWN = '/?seed=42&tier=phone';
// The worker's click radius, 24 world px, in Q8: a tile and a half.
const INSPECT_RADIUS_Q8 = 24 * SUBPIXELS;
const NO_BLOB = 'No blob here';
const PHONE = { width: 390, height: 844 };
// Keeps a click off the view's edges and the HUD laid over its top.
const MARGIN_CSS_PX = 8;
// Time enough for a wrongly sent inspect to load the panel and show its answer.
const QUIET_MS = 500;

type Button = 'left' | 'right';
const CHORDS: [string, Button, Button][] = [
  ['right released first', 'right', 'left'],
  ['left released first', 'left', 'right'],
];

// The world the page builds for this URL: a town of the phone tier's whole crowd, held at tick 0 by reduced motion.
const town = new Uint8Array(readFileSync(new URL('../../../../assets/maps/town.nmap', import.meta.url)));
const world = createStandInTown(42, 'phone', parseMap(town.buffer), TIER_AGENTS.phone);

// The look's parts as looks.py names them, written out here so the page's own table is checked against another.
const HUES = ['sun', 'lilac', 'rose', 'ice', 'mint', 'silver'];
const EYES = ['round', 'dot', 'tall', 'wide'];
const PATTERNS = ['plain', 'speckle', 'spots', 'patch'];
// A shop takes its good's name, which is the firm row's good: 0 is the generic good.
const SHOPS = ['Shop', 'Bakery', 'Greengrocer', 'Fishmonger', 'Dairy', 'Draper', 'Smithy', 'Fuel Store'];

interface View {
  width: number;
  height: number;
  hudBottom: number;
  dpr: number;
  camera: { x: number; y: number; zoom: number };
  canvas: [number, number];
}

// What the card shows of a blob: its name and its rows, in the order the page lays them out, and the look its picture is drawn from.
interface Card {
  name: string;
  look: number;
  rows: [string, string][];
}

// The labels the card shows while More is closed, in order. Bought today and Look lie behind More.
const SHOWN_LABELS = ['Doing', 'Job', 'Pay', 'Wallet', 'Home', 'Lives with'];
const MORE_LABELS = ['Bought today', 'Look'];
const LOOK_NOTE = 'Looks are random at birth and change nothing in the sim.';
// On a desktop the card is 300 px wide and 60% of the view's height at most.
const MAX_CARD_WIDTH = 300;
const MAX_CARD_SHARE = 0.6;
// A little over the card's refresh, which asks again every 1,000 ms.
const REFRESH_WAIT_MS = 1500;

async function openPaused(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(TOWN);
  await page.waitForFunction(() => performance.getEntriesByName('app:interactive').length > 0);
}

// The view sits at the page's top-left, so a whole client pixel times the ratio is the page's device pixel.
async function viewOf(page: Page): Promise<View> {
  return page.evaluate(() => {
    const view = document.querySelector('#view')?.getBoundingClientRect();
    const hud = document.querySelector('#hud')?.getBoundingClientRect();
    const app = window.__app;
    if (!view || !hud || !app || view.left !== 0 || view.top !== 0) throw new Error('the page has no view at 0, 0');
    const { x, y, zoom } = app.camera;
    return {
      width: view.width,
      height: view.height,
      hudBottom: hud.bottom,
      dpr: devicePixelRatio,
      camera: { x, y, zoom },
      canvas: [app.renderer.canvas.width, app.renderer.canvas.height],
    };
  });
}

// Intl here, so the page's own digit grouping is checked against an independent formatter.
function money(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function lookText(look: number): string {
  const hue = HUES[look % 6];
  const eyes = EYES[Math.floor(look / 6) % 4];
  return `${hue[0].toUpperCase()}${hue.slice(1)} body, ${eyes} eyes, ${PATTERNS[Math.floor(look / 24)]} pattern`;
}

// The names of the others in the blob's household, in household order.
function housemates(agent: number): string[] {
  const { agents, households } = world;
  const household = householdOf(households, agent);
  const first = firstMemberOf(households, household);
  const others: string[] = [];
  for (let member = first; member < first + households.size[household]; member++) {
    if (member !== agent) others.push(personName(agents.nameKey[member]));
  }
  return others;
}

// The card the page shows for a blob, read from the twin.
function cardOf(agent: number): Card {
  const { agents, blob, firms, goods, households } = world;
  blob.at(agent);
  const employer = blob.employer;
  const others = housemates(agent);
  return {
    name: personName(blob.nameKey),
    look: agents.look[agent],
    rows: [
      ['Doing', agents.action[agent] === ACTION_WALK ? 'Walking' : 'Idle'],
      ['Job', employer < 0 ? 'Out of work' : `Works at ${SHOPS[goods.good[employer]]} ${employer + 1}`],
      ['Pay', employer < 0 ? 'None' : `${money(firms.wage[employer])} a month`],
      ['Wallet', money(blob.cash)],
      ['Home', `House ${households.home[householdOf(households, agent)] + 1}`],
      ['Lives with', others.length === 0 ? 'No one' : others.join(', ')],
      // The page is held at tick 0, before the first economy day has sold anything.
      ['Bought today', 'Nothing yet'],
      ['Look', lookText(agents.look[agent])],
    ],
  };
}

// The row the worker finds for a device pixel: the page's worldAt, rounded to Q8 as the worker rounds it. -1 is no blob.
function agentAt(view: View, deviceX: number, deviceY: number): number {
  const x = view.camera.x + deviceX / view.camera.zoom;
  const y = view.camera.y + deviceY / view.camera.zoom;
  return nearestAgent(world.agents, Math.round(x * SUBPIXELS), Math.round(y * SUBPIXELS), INSPECT_RADIUS_Q8);
}

// What the worker answers for a device pixel. null is no blob.
function answerAt(view: View, deviceX: number, deviceY: number): Card | null {
  const agent = agentAt(view, deviceX, deviceY);
  return agent < 0 ? null : cardOf(agent);
}

function inView(view: View, clientX: number, clientY: number): boolean {
  const xInside = clientX >= MARGIN_CSS_PX && clientX <= view.width - MARGIN_CSS_PX;
  return xInside && clientY >= view.hudBottom + MARGIN_CSS_PX && clientY <= view.height - MARGIN_CSS_PX;
}

// The first client pixel, on a grid a tile apart, clear of the HUD and the view's edges with no blob within the click radius of it.
// Highcourt fills the view, so such a spot lies over a house or water, not off the town.
function emptyPoint(view: View): [number, number] {
  for (let clientY = Math.ceil(view.hudBottom) + MARGIN_CSS_PX; clientY <= view.height - MARGIN_CSS_PX; clientY += TILE_PX) {
    for (let clientX = MARGIN_CSS_PX; clientX <= view.width - MARGIN_CSS_PX; clientX += TILE_PX) {
      if (answerAt(view, clientX * view.dpr, clientY * view.dpr) === null) return [clientX, clientY];
    }
  }
  throw new Error('a blob lies within the click radius of every spot in view');
}

// The whole client pixel nearest the first blob drawn clear of the HUD and the view's edges, and past the first `skip` such
// blobs. With the card open, `corner` keeps to the view's top-left quarter, which the card never covers.
function blobPoint(view: View, skip = 0, corner = false): [number, number] {
  const { x, y, count } = world.agents;
  let seen = 0;
  for (let i = 0; i < count[0]; i++) {
    const clientX = Math.round(((x[i] / SUBPIXELS - view.camera.x) * view.camera.zoom) / view.dpr);
    const clientY = Math.round(((y[i] / SUBPIXELS - view.camera.y) * view.camera.zoom) / view.dpr);
    const inCorner = clientX < view.width / 2 && clientY < view.height / 2;
    if (inView(view, clientX, clientY) && (inCorner || !corner) && seen++ === skip) return [clientX, clientY];
  }
  throw new Error('no blob is drawn clear of the HUD');
}

// Two blobs in the view's top-left quarter, which show different cards, with the client pixels that find them.
function twoBlobs(view: View): [[number, number, Card], [number, number, Card]] {
  const found: [number, number, Card][] = [];
  for (let skip = 0; found.length < 2; skip++) {
    const [clientX, clientY] = blobPoint(view, skip, true);
    const card = answerAt(view, clientX * view.dpr, clientY * view.dpr);
    if (card && (found.length === 0 || card.name !== found[0][2].name)) found.push([clientX, clientY, card]);
  }
  return [found[0], found[1]];
}

// The card's dialog, found by the blob's name, which labels it.
function dialogOf(page: Page, name: string): Locator {
  return page.getByRole('dialog', { name, exact: true });
}

// A card's value for a label, found by the label.
function rowValue(dialog: Locator, label: string): Locator {
  return dialog.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');
}

// With More closed, the visible labels are the ones the page shows first, in order; the town that wanders has no needs or
// personality to show, so those lists stay hidden.
async function expectCard(page: Page, card: Card): Promise<Locator> {
  const dialog = dialogOf(page, card.name);
  await expect(dialog).toBeVisible();
  for (const [label, value] of card.rows) await expect(rowValue(dialog, label)).toHaveText(value);
  await expect(dialog.locator('dt:visible')).toHaveText(SHOWN_LABELS);
  return dialog;
}

// The atlas frames of a standing blob of this look, as looks.py names them: body, pattern unless plain, and face.
function layerNames(look: number): string[] {
  const hue = HUES[look % 6];
  const eyes = EYES[Math.floor(look / 6) % 4];
  const pattern = PATTERNS[Math.floor(look / 24)];
  return [
    `characters/blob_${hue}_stand_down`,
    ...(pattern === 'plain' ? [] : [`characters/pattern_${pattern}_${hue}_stand_down`]),
    `characters/face_neutral${eyes === 'round' ? '' : `-${eyes}`}_down`,
  ];
}

interface PortraitReading {
  // Whether every pixel equals the atlas's own layers, drawn by name at the portrait's scale, and the canvas is not blank.
  same: boolean;
  // Device pixels to an art pixel, and the canvas's CSS width.
  scale: number;
  cssWidth: number;
  pixelated: string;
}

// The picture on the card, once drawn, read against the atlas page: the three layers stacked at one corner, since a standing
// blob's frames share a size and an anchor and its face sits at no offset.
async function readPortrait(page: Page, look: number): Promise<PortraitReading> {
  await expect(page.locator('#blob-modal canvas')).toBeVisible();
  return page.evaluate(async (names) => {
    const portrait = document.querySelector<HTMLCanvasElement>('#blob-modal canvas');
    if (!portrait) throw new Error('the card has no picture');
    const [atlas, pixels] = await Promise.all([
      fetch('atlas/atlas.json').then((response) => response.json() as Promise<{ frames: Record<string, { x: number; y: number; w: number; h: number }> }>),
      fetch('atlas/atlas.webp').then((response) => response.blob()),
    ]);
    const image = await createImageBitmap(pixels);
    const scale = portrait.width / atlas.frames[names[0]].w;
    const reference = document.createElement('canvas');
    reference.width = portrait.width;
    reference.height = portrait.height;
    const drawing = reference.getContext('2d');
    if (!drawing) throw new Error('no 2D context for the reference');
    drawing.imageSmoothingEnabled = false;
    for (const name of names) {
      const { x, y, w, h } = atlas.frames[name];
      drawing.drawImage(image, x, y, w, h, 0, 0, w * scale, h * scale);
    }
    const bytes = (canvas: HTMLCanvasElement): Uint8ClampedArray =>
      canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? new Uint8ClampedArray();
    const [drawn, expected] = [bytes(portrait), bytes(reference)];
    const style = getComputedStyle(portrait);
    // Every fourth byte is a pixel's alpha.
    const painted = drawn.some((byte, i) => i % 4 === 3 && byte > 0);
    return {
      same: painted && drawn.length === expected.length && drawn.every((byte, i) => byte === expected[i]),
      scale,
      cssWidth: Number.parseFloat(style.width),
      pixelated: style.imageRendering,
    };
  }, layerNames(look));
}

// A blob found opens its card, and no blob says so in the short line.
async function expectAnswer(page: Page, answer: Card | null): Promise<void> {
  if (answer) {
    await expectCard(page, answer);
    await expect(page.locator('#inspector')).toHaveText('');
  } else {
    await expect(page.locator('#inspector')).toHaveText(NO_BLOB);
  }
}

async function expectNoInspector(page: Page): Promise<void> {
  await page.waitForTimeout(QUIET_MS);
  await expect(page.locator('#inspector')).toHaveCount(0);
}

async function pressOver(page: Page, clientX: number, clientY: number): Promise<void> {
  await page.mouse.move(clientX, clientY);
  await page.mouse.down();
}

// Opens the card of the first blob in view, and returns what it shows.
async function openCard(page: Page): Promise<Card> {
  const view = await viewOf(page);
  const [clientX, clientY] = blobPoint(view);
  const card = answerAt(view, clientX * view.dpr, clientY * view.dpr);
  if (!card) throw new Error('the first blob in view is not found under its own point');
  await page.mouse.click(clientX, clientY);
  await expectCard(page, card);
  return card;
}

test('opens a card with the name, work, wallet, home, doing and look of the blob under a click', async ({ page }) => {
  await openPaused(page);
  const card = await openCard(page);
  const dialog = dialogOf(page, card.name);
  // The page stays live behind it, so it is not marked modal.
  await expect(dialog).not.toHaveAttribute('aria-modal');
  await expect(dialog.locator('h2')).toHaveText(card.name);
  // The focus moves into the card, on its one control.
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(page.locator('#inspector')).toHaveText('');
  // Its picture is the blob's own sprite, 3 device pixels to an art pixel, and is for the eye alone.
  expect(await readPortrait(page, card.look)).toEqual({ same: true, scale: 3, cssWidth: 54, pixelated: 'pixelated' });
  // Read against another look's layers, the same picture differs, so the comparison can tell.
  expect((await readPortrait(page, (card.look + 1) % 96)).same).toBe(false);
  await expect(dialog.locator('canvas')).toHaveAttribute('aria-hidden', 'true');
});

// The first blob in the view's top-left quarter whose look the test accepts, with the client pixel that finds it.
function blobLooking(view: View, accepts: (look: number) => boolean): [number, number, Card] {
  for (let skip = 0; ; skip++) {
    const [clientX, clientY] = blobPoint(view, skip, true);
    const card = answerAt(view, clientX * view.dpr, clientY * view.dpr);
    if (card && accepts(card.look)) return [clientX, clientY, card];
  }
}

test('draws a plain look with round eyes and a patterned look with other eyes as the atlas holds them', async ({ page }) => {
  await openPaused(page);
  const view = await viewOf(page);
  // Look 0 to 5 is a plain blob with round eyes, whose picture has no pattern layer; the rest wear a pattern or other eyes.
  const plain = blobLooking(view, (look) => look < 6);
  const patterned = blobLooking(view, (look) => look >= 24 && Math.floor(look / 6) % 4 !== 0);
  for (const [clientX, clientY, card] of [plain, patterned]) {
    await page.mouse.click(clientX, clientY);
    await expectCard(page, card);
    expect((await readPortrait(page, card.look)).same).toBe(true);
  }
});

test("sits in the view's bottom-right corner, clear of the zoom buttons", async ({ page }) => {
  await openPaused(page);
  const card = await openCard(page);
  const view = await viewOf(page);
  const box = await dialogOf(page, card.name).boundingBox();
  const zoom = await page.getByRole('group', { name: 'Zoom' }).boundingBox();
  if (!box || !zoom) throw new Error('the card or the zoom buttons have no box');
  expect(box.x + box.width).toBeCloseTo(view.width - MARGIN_CSS_PX, 0);
  expect(box.y + box.height).toBeCloseTo(view.height - MARGIN_CSS_PX, 0);
  expect(box.x).toBeGreaterThan(zoom.x + zoom.width);
});

test('keeps Bought today, Look and the looks note behind More, within 300 px and 60% of the view, and a refresh leaves More as it was', async ({ page }) => {
  await openPaused(page);
  const card = await openCard(page);
  const view = await viewOf(page);
  const dialog = dialogOf(page, card.name);
  const more = dialog.locator('summary');
  const note = dialog.getByText(LOOK_NOTE);
  const expectCompact = async (): Promise<void> => {
    const box = await dialog.boundingBox();
    if (!box) throw new Error('the card has no box');
    expect(box.width).toBeLessThanOrEqual(MAX_CARD_WIDTH);
    expect(box.height).toBeLessThanOrEqual(view.height * MAX_CARD_SHARE + 1);
  };

  await expect(more).toHaveText('More');
  for (const label of MORE_LABELS) await expect(rowValue(dialog, label)).toBeHidden();
  await expect(note).toBeHidden();
  await expectCompact();

  await more.click();
  await expect(note).toBeVisible();
  for (const [label, value] of card.rows.filter(([label]) => MORE_LABELS.includes(label))) {
    await expect(rowValue(dialog, label)).toBeVisible();
    await expect(rowValue(dialog, label)).toHaveText(value);
  }
  await expectCompact();
  // The open card asks for its blob again about every second, and fills itself again without closing More.
  await page.waitForTimeout(REFRESH_WAIT_MS);
  await expect(note).toBeVisible();

  // The keyboard works it too: More is a button for Enter and Space, and the focus stays on it as the rows hide.
  await more.press('Enter');
  await expect(note).toBeHidden();
  await expect(more).toBeFocused();
});

test('closes on Escape, and on its Close button, and gives the view the focus back', async ({ page }) => {
  await openPaused(page);
  const card = await openCard(page);
  await page.keyboard.press('Escape');
  await expect(dialogOf(page, card.name)).toBeHidden();
  await expect(page.locator('#view')).toBeFocused();

  await openCard(page);
  await dialogOf(page, card.name).getByRole('button', { name: 'Close' }).click();
  await expect(dialogOf(page, card.name)).toBeHidden();
  await expect(page.locator('#view')).toBeFocused();
});

test('closes on Escape from the view too, and while a HUD button has the focus', async ({ page }) => {
  await openPaused(page);
  const card = await openCard(page);

  // A click on the town takes the focus to the view, and Escape there closes the card as well.
  const [emptyX, emptyY] = emptyPoint(await viewOf(page));
  await page.mouse.click(emptyX, emptyY);
  await expect(page.locator('#view')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialogOf(page, card.name)).toBeHidden();

  // The HUD lies outside the view, so Escape from its button reaches the card by the document.
  await openCard(page);
  const speedOne = page.getByRole('group', { name: 'Speed' }).getByRole('button', { name: '1×', exact: true });
  await speedOne.focus();
  await expect(speedOne).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialogOf(page, card.name)).toBeHidden();
});

test('fills the card again for another blob, in the one dialog', async ({ page }) => {
  await openPaused(page);
  const [[firstX, firstY, first], [secondX, secondY, second]] = twoBlobs(await viewOf(page));
  await page.mouse.click(firstX, firstY);
  await expectCard(page, first);
  await page.mouse.click(secondX, secondY);
  await expectCard(page, second);
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('says so when no blob is within the click radius, and leaves an open card as it was', async ({ page }) => {
  await openPaused(page);
  const [emptyX, emptyY] = emptyPoint(await viewOf(page));
  await page.mouse.click(emptyX, emptyY);
  await expect(page.locator('#inspector')).toHaveText(NO_BLOB);
  await expect(page.getByRole('dialog')).toBeHidden();

  const card = await openCard(page);
  await expect(page.locator('#inspector')).toHaveText('');
  await page.mouse.click(emptyX, emptyY);
  await expect(page.locator('#inspector')).toHaveText(NO_BLOB);
  await expectCard(page, card);
});

test('ignores a right-button click', async ({ page }) => {
  await openPaused(page);
  const [clientX, clientY] = blobPoint(await viewOf(page));
  await page.mouse.click(clientX, clientY, { button: 'right' });
  await expectNoInspector(page);
});

test('inspects where a press that moved 3 px is released', async ({ page }) => {
  await openPaused(page);
  const [clientX, clientY] = blobPoint(await viewOf(page));
  await pressOver(page, clientX, clientY);
  await page.mouse.move(clientX + 3, clientY);
  await page.mouse.up();
  // The press panned the view with it, so the release point lies over the blob the press went down on.
  const view = await viewOf(page);
  const answer = answerAt(view, (clientX + 3) * view.dpr, clientY * view.dpr);
  expect(answer).not.toBeNull();
  await expectAnswer(page, answer);
});

test('never inspects after a 6 px drag', async ({ page }) => {
  await openPaused(page);
  const [clientX, clientY] = blobPoint(await viewOf(page));
  await pressOver(page, clientX, clientY);
  await page.mouse.move(clientX + 6, clientY);
  await page.mouse.up();
  await expectNoInspector(page);
});

for (const [order, first, second] of CHORDS) {
  test(`never inspects a press chorded with the right button, ${order}`, async ({ page }) => {
    await openPaused(page);
    const [clientX, clientY] = blobPoint(await viewOf(page));
    await pressOver(page, clientX, clientY);
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: first });
    await page.mouse.up({ button: second });
    await expectNoInspector(page);
  });
}

test('shows the blob at the centre on Enter', async ({ page }) => {
  await openPaused(page);
  const view = await viewOf(page);
  await page.locator('#view').press('Enter');
  await expectAnswer(page, answerAt(view, view.canvas[0] / 2, view.canvas[1] / 2));
});

// How often each blob changes what it is doing in a run of the page's own world, in Node: a blob that does so often shows a
// moving card within seconds at 16x, which runs 160 ticks a second.
const RUN_TICKS = 400;
const BUSY_CHANGES = 3;

function actionChanges(): Int32Array {
  const run = createStandInTown(42, 'phone', parseMap(town.buffer), TIER_AGENTS.phone);
  const { action, count } = run.agents;
  const changes = new Int32Array(count[0]);
  const last = action.slice(0, changes.length);
  for (let tick = 0; tick < RUN_TICKS; tick++) {
    step(run);
    for (let agent = 0; agent < changes.length; agent++) {
      if (action[agent] === last[agent]) continue;
      changes[agent]++;
      last[agent] = action[agent];
    }
  }
  return changes;
}

// The first blob in the view's top-left quarter that changes what it is doing often, with the point that finds it.
function busyBlob(view: View, changes: Int32Array): [number, number, Card] {
  for (let skip = 0; ; skip++) {
    const [clientX, clientY] = blobPoint(view, skip, true);
    const agent = agentAt(view, clientX * view.dpr, clientY * view.dpr);
    if (agent >= 0 && changes[agent] >= BUSY_CHANGES) return [clientX, clientY, cardOf(agent)];
  }
}

const DOING_ROW = 0;

test('refreshes the open card about once a second, so what the blob is doing changes as the town runs', async ({ page }) => {
  const changes = actionChanges();
  await openPaused(page);
  const [clientX, clientY, card] = busyBlob(await viewOf(page), changes);
  await page.mouse.click(clientX, clientY);
  const dialog = await expectCard(page, card);
  const doing = rowValue(dialog, 'Doing');
  await expect(doing).toHaveText(card.rows[DOING_ROW][1]);

  await page.getByRole('group', { name: 'Speed' }).getByRole('button', { name: '16×', exact: true }).click();
  await page.locator('#play').click();
  await expect(doing).not.toHaveText(card.rows[DOING_ROW][1], { timeout: 20_000 });
  // The same card of the same blob, filled again in the one dialog.
  await expect(dialogOf(page, card.name)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('keeps the card on a refresh answered for another blob, and closes it on one for a blob that is gone', async ({ page }) => {
  await openPaused(page);
  const view = await viewOf(page);
  const [clientX, clientY] = blobPoint(view);
  const agent = agentAt(view, clientX * view.dpr, clientY * view.dpr);
  await page.mouse.click(clientX, clientY);
  const card = cardOf(agent);
  await expectCard(page, card);
  // Answers each refresh itself, with a blob's row that is not the card's and then with none, as the worker does for a row
  // past its count, and counts the answers.
  await page.evaluate((shown) => {
    const worker = window.__app?.worker;
    if (!worker) throw new Error('the page has no worker');
    const post = worker.postMessage.bind(worker) as (message: unknown) => void;
    const rows = [shown + 1, -1];
    let answered = 0;
    Object.defineProperty(worker, 'postMessage', {
      value: (message: { type: string }) => {
        if (message.type !== 'inspectAgent') return post(message);
        const agent = rows[Math.min(answered++, rows.length - 1)];
        const data = {
          type: 'inspected', tick: 0, agent, nameKey: 1, cents: 0, employer: -1, employerGood: 0, wage: 0, look: 0, action: 0,
          home: -1, members: [], bought: [],
          activity: -1, phase: 0, reason: 0, partner: -1, partnerKey: 0, needs: [], traits: [], friends: [], host: -1, hostKey: 0,
        };
        setTimeout(() => worker.dispatchEvent(new MessageEvent('message', { data })));
        Object.assign(window, { answered });
      },
    });
  }, agent);
  await page.waitForFunction(() => (window as unknown as { answered?: number }).answered === 1);
  await page.waitForTimeout(500);
  await expectCard(page, card);
  await page.waitForFunction(() => (window as unknown as { answered?: number }).answered === 2);
  await expect(dialogOf(page, card.name)).toBeHidden();
  await expect(page.locator('#inspector')).toHaveText('That blob is gone');
});

test('closes the card when another town opens under it', async ({ page }) => {
  await openPaused(page);
  const card = await openCard(page);
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  const list = page.getByRole('combobox', { name: 'Go to a settlement' });
  await expect(list).toBeEnabled({ timeout: 60_000 });
  // The first country's next settlement, the capital being Highcourt, the town the sim runs.
  const next = (await list.locator('optgroup').first().locator('option').nth(1).textContent()) ?? '';
  await list.selectOption({ label: next });
  await page.getByRole('button', { name: `Enter ${next}` }).click();
  await expect(page.locator('#hud-town')).toHaveText(next, { timeout: 60_000 });
  await expect(dialogOf(page, card.name)).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

// openAtScale launches the browser at 2x: a context's deviceScaleFactor alone is no real 2x in Chromium or Firefox.
test.describe('on a 2x screen', () => {
  test('finds the blob under a click after a zoom step', async ({ openAtScale }) => {
    const page = await openAtScale(2);
    await openPaused(page);
    const fitted = await viewOf(page);
    expect(fitted.dpr).toBe(2);
    expect(fitted.canvas).toEqual([2 * fitted.width, 2 * fitted.height]);
    await page.locator('#view').press('+');
    await expect.poll(async () => (await viewOf(page)).camera.zoom).toBe(fitted.camera.zoom + 1);
    const view = await viewOf(page);
    const [clientX, clientY] = blobPoint(view);
    await page.mouse.click(clientX, clientY);
    await expectAnswer(page, answerAt(view, clientX * view.dpr, clientY * view.dpr));
  });

  // 3 CSS pixels to an art pixel is 6 device pixels at 2x, and at 1.5x the whole 5 nearest 4.5, so the canvas is 60 CSS px wide.
  for (const [dpr, scale, cssWidth] of [[2, 6, 54], [1.5, 5, 60]]) {
    test(`draws the portrait in whole device pixels at ${dpr}x`, async ({ openAtScale }) => {
      const page = await openAtScale(dpr);
      await openPaused(page);
      const card = await openCard(page);
      expect(await readPortrait(page, card.look)).toEqual({ same: true, scale, cssWidth, pixelated: 'pixelated' });
    });
  }
});

test.describe('with a touch screen', () => {
  test.use({ hasTouch: true });

  test('never inspects when a second pointer joins the press', async ({ page }) => {
    await openPaused(page);
    const [clientX, clientY] = blobPoint(await viewOf(page));
    await pressOver(page, clientX, clientY);
    await page.touchscreen.tap(clientX, clientY);
    await page.mouse.up();
    await expectNoInspector(page);
  });
});

// Serious and critical violations block, as in the HUD's check.
async function blockingViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).include('#blob-modal').analyze();
  return results.violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`);
}

test('passes axe on the card at a desktop size', async ({ page }) => {
  await openPaused(page);
  await openCard(page);
  expect(await blockingViolations(page)).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('sits as a bottom sheet that leaves the town visible, and passes axe', async ({ page }) => {
    await openPaused(page);
    const card = await openCard(page);
    const box = await dialogOf(page, card.name).boundingBox();
    if (!box) throw new Error('the card has no box');
    expect([box.x, box.width]).toEqual([0, PHONE.width]);
    expect(box.y + box.height).toBeCloseTo(PHONE.height, 0);
    // The sheet takes the screen's lower half at most, so the town stays in view above it.
    expect(box.y).toBeGreaterThanOrEqual(PHONE.height / 2);
    // The picture, the name and what the blob is doing show without a scroll.
    const dialog = dialogOf(page, card.name);
    await expect(dialog.locator('canvas')).toBeInViewport({ ratio: 1 });
    await expect(dialog.locator('h2')).toBeInViewport({ ratio: 1 });
    await expect(rowValue(dialog, 'Doing')).toBeInViewport({ ratio: 1 });
    expect(await blockingViolations(page)).toEqual([]);
  });
});
