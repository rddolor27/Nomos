import { expect, type Locator, type Page } from 'playwright/test';

// Large worlds take seconds to make, and the legend lists a country once one is in.
export async function showMap(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.locator('#map .map-legend li')).not.toHaveCount(0, { timeout: 60_000 });
}

export function findGoToList(page: Page): Locator {
  return page.getByRole('combobox', { name: 'Go to a settlement' });
}
