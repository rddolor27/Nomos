import { defineConfig } from 'playwright/test';
import { WEB } from './apps/web/test/browser/web.ts';

const HARNESS = 'http://127.0.0.1:5174';

// CI runners have no GPU, so WebGL2 runs on SwiftShader, which recent Chromium enables only on request.
const CHROMIUM = {
  browserName: 'chromium' as const,
  launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
};
const FRAME_BUDGET = '**/test/browser/perf.spec.ts';
const BUILT = '**/dist/**';

export default defineConfig({
  testDir: '.',
  testMatch: '**/test/browser/**/*.spec.ts',
  forbidOnly: !!process.env.CI,
  // SwiftShader draws on the CPU, so parallel browsers starve each other (owner, 10 October 2026).
  workers: 1,
  reporter: process.env.CI ? [['github'], ['dot'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: HARNESS },
  projects: [
    // Firefox and WebKit return before launch (owner, 10 October 2026).
    { name: 'chromium', testIgnore: [FRAME_BUDGET, BUILT], use: CHROMIUM },
    { name: 'perf', testMatch: FRAME_BUDGET, testIgnore: BUILT, dependencies: ['chromium'], workers: 1, use: CHROMIUM },
  ],
  webServer: [
    {
      command: 'pnpm --filter @nomos/render-gl harness',
      url: HARNESS,
      reuseExistingServer: !process.env.CI,
    },
    {
      // A preview started by hand is reused outside CI and serves whatever it last built.
      command: 'pnpm --filter @nomos/web build && pnpm --filter @nomos/web preview',
      url: WEB,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
