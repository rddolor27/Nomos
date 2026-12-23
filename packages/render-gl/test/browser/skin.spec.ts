import { expect, test, type Locator, type Page } from 'playwright/test';

const CITIZEN = '#f7c948';

let errors: string[] = [];

test.skip(({ browserName }) => browserName !== 'chromium', 'the toggle is plain DOM, so one engine proves it');

test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

// Draws a fresh frame and reports the skin drawn and whether citizens' dots show in it.
function drawFrame(page: Page): Promise<{ skin: string | undefined; dots: boolean }> {
  return page.evaluate((citizen) => {
    const harness = window.harness;
    harness.push(0);
    const stats = harness.draw();
    return { skin: harness.renderer?.drawnSkin, dots: (stats.counts[citizen] ?? 0) > 0 };
  }, CITIZEN);
}

function findRadio(page: Page, name: string): Locator {
  return page.getByRole('radio', { name, exact: true });
}

test('follows the parameter and the toggle', async ({ page }) => {
  await page.goto('/?skin=town');
  await page.evaluate(() => window.harness.boot({ agents: 1_000 }));
  const output = page.locator('fieldset output');
  const dotsDrawn = { skin: 'dots', dots: true };

  await expect(findRadio(page, 'Town')).toBeChecked();
  await expect(output).toBeEmpty();
  // The harness lends no town, so the town draws as dots.
  expect(await drawFrame(page)).toEqual(dotsDrawn);

  await findRadio(page, 'Dots').check();
  await expect(output).toBeEmpty();
  expect(await drawFrame(page)).toEqual(dotsDrawn);

  await findRadio(page, 'Auto').check();
  await expect(output).toBeEmpty();
  expect(await drawFrame(page)).toEqual(dotsDrawn);

  await findRadio(page, 'Auto').focus();
  await page.keyboard.press('ArrowRight');
  await expect(findRadio(page, 'Dots')).toBeChecked();
  await expect(findRadio(page, 'Dots')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(findRadio(page, 'Blobs')).toBeChecked();
  await expect(output).toHaveText('Blobs is not built yet: showing dots');
  await page.keyboard.press('ArrowLeft');
  await expect(findRadio(page, 'Dots')).toBeChecked();
  await expect(output).toBeEmpty();
  expect(await drawFrame(page)).toEqual(dotsDrawn);
});

// A lent town draws instead of the dots for the town skin, and steps aside for any other, which the dots then draw.
test('draws a lent town for the town skin alone', async ({ page }) => {
  await page.goto('/?skin=town');
  await page.evaluate(() => window.harness.boot({ agents: 1_000 }));
  await page.evaluate(() => {
    window.harness.renderer?.setTown({ draw: (_camera, _alpha, view) => (view.drawnSkin === 'town' ? 7 : undefined) });
  });
  const readDrawn = (): Promise<[string | undefined, number | undefined]> =>
    page.evaluate(() => {
      window.harness.push(0);
      window.harness.draw();
      return [window.harness.renderer?.drawnSkin, window.harness.renderer?.drawnAgents];
    });

  expect(await readDrawn()).toEqual(['town', 7]);
  await findRadio(page, 'Dots').check();
  expect(await readDrawn()).toEqual(['dots', 1_000]);
  expect(await drawFrame(page)).toEqual({ skin: 'dots', dots: true });
  await findRadio(page, 'Town').check();
  expect(await readDrawn()).toEqual(['town', 7]);
});
