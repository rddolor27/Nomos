import { requireElement, startApp, type App } from './app/app.ts';
import { SIM_BUILD, takeBoot } from './app/boot.ts';
import { computeFrameMedianMs, mountHud } from './panels/hud.ts';
import { bindLifecycle } from './app/lifecycle.ts';
import { readBackendFromQuery, isDevRequested, readSeedFromQuery } from './app/query.ts';
import { chooseTier, detectDeviceClass, loadVerdict, saveVerdict, readTierFromQuery, judgeTier } from './app/tiers.ts';

performance.mark('main:eval');

// Counts as the user's pause, so a tab switch never resumes it (R2).
function prefersReducedMotion(win: Window): boolean {
  return win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function pickRandomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

// Reading localStorage itself throws where storage is blocked, as in Safari's private mode.
function readStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// The verdict applies from the next start: switching mid-run would write canonical state outside the day boundary.
function checkTier(app: App, storage: Storage | null): void {
  const tickMs: number[] = [];
  let judged = false;
  app.onStats((_tick, systemMs) => {
    if (judged) return;
    tickMs.push(Object.values(systemMs).reduce((sum, ms) => sum + ms, 0));
    const verdict = judgeTier(tickMs, app.agents);
    if (verdict === null) return;
    saveVerdict(storage, SIM_BUILD, verdict);
    judged = true;
  });
}

function waitForNextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// Not awaited, so it can mount after interactive, and a failed chunk leaves the page alone.
async function mountEconomyPanel(app: App): Promise<void> {
  const { mountEconomy } = await import('./panels/economy.ts');
  mountEconomy(requireElement(document, '#economy'), app);
}

// Downloaded only after the first frame (R5), at once to save round trips; each mounts in its own task so input never
// waits (load-memory.md §2).
async function loadAfterFirstFrame(app: App, dev: boolean): Promise<void> {
  await app.firstFrame;
  const cameraInputModule = import('./view/camera-input.ts');
  const chartsModule = import('./panels/charts.ts');
  const controlsModule = dev ? import('./panels/controls.ts') : null;
  mountHud(requireElement(document, '#hud'), app, dev);
  const { bindCameraInput, loadTownSkin } = await cameraInputModule;
  bindCameraInput(requireElement(document, '#view'), app);
  await waitForNextTask();
  const { mountCharts } = await chartsModule;
  const charts = mountCharts(requireElement(document, '#charts'));
  app.onStats((tick, systemMs) => charts.push(tick, systemMs, computeFrameMedianMs(app.frameMs)));
  if (controlsModule) {
    await waitForNextTask();
    const { mountControls } = await controlsModule;
    mountControls(app);
  }
  performance.mark('app:interactive');
  mountEconomyPanel(app).catch((error: unknown) => console.error(error));
  // Last, as nothing waits on it.
  await loadTownSkin(app);
}

const search = location.search;
const storage = readStorage();
const device = detectDeviceClass(navigator, matchMedia('(pointer: coarse) and (hover: none)').matches);
const verdict = loadVerdict(storage, SIM_BUILD);
const tierAsked = readTierFromQuery(search);
const tier = chooseTier(device, verdict, tierAsked);

const start = {
  seed: readSeedFromQuery(search, pickRandomSeed),
  tier,
  tierNamed: tierAsked !== null,
  backend: readBackendFromQuery(search),
  paused: prefersReducedMotion(window),
};
const dev = isDevRequested(search);

startApp(takeBoot(), document, start)
  .then((app) => {
    bindLifecycle(document, window, app);
    if (device === 'phone' && tier === 'phone' && verdict === null) checkTier(app, storage);
    return loadAfterFirstFrame(app, dev);
  })
  // startApp already told the user in #status.
  .catch((error: unknown) => console.error(error));
