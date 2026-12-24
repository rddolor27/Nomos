import { expect, test } from 'playwright/test';

let errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/worker.html');
  await page.waitForFunction(() => window.workerHarness !== undefined);
});

test('opens the town at 07:00 with every agent on a walkable tile', async ({ page }) => {
  const spawn = await page.evaluate(() => window.workerHarness.spawn(42));
  // The opening run stops at 07:00. A stall's keeper is the one blob off the walk grid (M2.7 Ruling 7), and Highcourt's
  // first gets to its counter at 07:30, so none is off it yet.
  expect(spawn).toEqual({ agents: 1_720, tick: 420, count: 1_720, offWalk: 0 });
  expect(errors).toEqual([]);
});

test('serves the map with its content type', async ({ page }) => {
  const { got, want } = await page.evaluate(() => window.workerHarness.fetchMapContentType());
  expect(got).toBe(want);
  expect(errors).toEqual([]);
});

// Chromium names the MapError in the error event's message, but Firefox gives only "Error:" and the error's own text.
const BAD_MAP_TEXT = 'not a Nomos map';

test('fails loudly on a bad map', async ({ page }) => {
  const message = await page.evaluate(() => window.workerHarness.failOn('<!doctype html>'));
  expect(message).toContain(BAD_MAP_TEXT);
  expect(errors.filter((error) => !error.includes(BAD_MAP_TEXT))).toEqual([]);
});
