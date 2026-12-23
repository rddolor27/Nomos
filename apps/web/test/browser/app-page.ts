import type { Page } from 'playwright/test';

// Paused from the start, as under reduced motion, and ready once the page is interactive.
export async function openPaused(page: Page, path: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  await page.waitForFunction(() => performance.getEntriesByName('app:interactive').length > 0);
}

export async function setVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { value, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

export async function readCamera(page: Page): Promise<{ x: number; y: number; zoom: number }> {
  return page.evaluate(() => {
    const { x, y, zoom } = window.__app?.camera ?? { x: NaN, y: NaN, zoom: NaN };
    return { x, y, zoom };
  });
}
