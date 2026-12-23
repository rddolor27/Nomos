import AxeBuilder from '@axe-core/playwright';
import type { Page } from 'playwright/test';

// Serious and critical violations block, as in the HUD's check.
export async function findBlockingViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).include('#blob-modal').analyze();
  return results.violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`);
}
