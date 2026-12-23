import { createWorldRenderer, fitCamera, observeDeviceSize, type Camera, type WorldRenderer } from '@nomos/render-gl';
import {
  TICK_MS,
  parseMap,
  type AppMessage,
  type EconomyMessage,
  type MapV1,
  type Speed,
  type Tier,
  type WorkerMessage,
} from '@nomos/sim-protocol';
import type { PlaceLayout } from '@nomos/sim-protocol/place';
import type { Boot } from './boot.ts';
import { startAgents } from './tiers.ts';

const FRAME_SAMPLES = 60;

export type StatsListener = (tick: number, systemMs: Record<string, number>) => void;
export type EconomyListener = (message: EconomyMessage) => void;
export type TownListener = (layout: PlaceLayout, name: string) => void;
export type SelectListener = (row: number) => void;

const NO_ROW = -1;

export interface Start {
  seed: number;
  tier: Tier;
  // ?tier= named it: the tier's whole count in stand-in homes.
  tierNamed: boolean;
  backend: 'auto' | 'canvas2d';
  // No tick runs until Play, and the first frame shows tick 0.
  paused: boolean;
}

export interface App {
  renderer: WorldRenderer;
  worker: Worker;
  tier: Tier;
  seed: number;
  agents: number;
  tick: number;
  camera: Camera;
  // The user's choice or the reduced-motion start; a hidden tab does not change it.
  paused: boolean;
  // Ticks per tick of wall time.
  speed: Speed;
  // Milliseconds, unordered.
  frameMs: number[];
  // Resolves as frame:first is marked.
  firstFrame: Promise<void>;
  setPaused(paused: boolean): void;
  setSpeed(speed: Speed): void;
  onStats(listener: StatsListener): void;
  // Called at once with the latest message, if any, so a late panel catches up.
  onEconomy(listener: EconomyListener): void;
  redraw(): void;
  // A view too small to measure fits on its first real size.
  fit(): void;
  readonly map: MapV1;
  // From open to opened; a query sent meanwhile is answered for the new town.
  opening: boolean;
  // The new town's blobs come in its first snapshot.
  showTown(map: MapV1, layout: PlaceLayout, name: string): void;
  // Called at once with the last town shown, if any.
  onTown(listener: TownListener): void;
  // Snapshot row, or -1; a skin that loads late reads it.
  selected: number;
  select(row: number): void;
  onSelect(listener: SelectListener): void;
}

declare global {
  interface Window {
    __app?: App;
  }
}

type SnapshotMessage = Extract<WorkerMessage, { type: 'snapshot' }>;

interface Scene {
  map: MapV1;
  size: [number, number] | null;
  fitted: boolean;
  // 0 until the first snapshot.
  snapshotAtMs: number;
  pushMs: number;
  dirty: boolean;
  drawnAlpha: number;
  drawnCamera: Camera | null;
  nextSample: number;
  firstFrameDrawn: (() => void) | null;
}

export function requireElement<T extends Element>(doc: Document, selector: string): T {
  const found = doc.querySelector<T>(selector);
  if (!found) throw new Error(`the page has no ${selector}`);
  return found;
}

function fail(status: HTMLElement, what: string, error: unknown): never {
  status.textContent = `${what}: ${error instanceof Error ? error.message : String(error)}`;
  throw error;
}

async function loadMap(boot: Boot, status: HTMLElement): Promise<{ bytes: ArrayBuffer; map: MapV1 }> {
  const bytes = await boot.map.catch((error: unknown) => fail(status, 'The town map did not load', error));
  performance.mark('map:fetched');
  try {
    return { bytes, map: parseMap(bytes) };
  } catch (error) {
    return fail(status, 'The town map could not be read', error);
  }
}

// A hidden view measures 0 × 0.
function fitTownToView(app: App, scene: Scene): void {
  const { map, size } = scene;
  if (scene.fitted || !size) return;
  app.camera = fitCamera(map.width, map.height, size[0], size[1]);
  scene.fitted = true;
  scene.dirty = true;
}

function recordFrame(app: App, scene: Scene, ms: number): void {
  if (app.frameMs.length < FRAME_SAMPLES) app.frameMs.push(ms);
  else app.frameMs[scene.nextSample] = ms;
  scene.nextSample = (scene.nextSample + 1) % FRAME_SAMPLES;
}

function markFirstFrame(scene: Scene): void {
  if (!scene.firstFrameDrawn || scene.snapshotAtMs === 0) return;
  performance.mark('frame:first');
  scene.firstFrameDrawn();
  scene.firstFrameDrawn = null;
}

// Draws only on a change, which spares phones' batteries.
function drawFrame(app: App, scene: Scene, nowMs: number): void {
  if (!scene.size) return;
  const alpha = Math.max(0, Math.min(1, (nowMs - scene.snapshotAtMs) / TICK_MS));
  if (!scene.dirty && alpha === scene.drawnAlpha && app.camera === scene.drawnCamera) return;
  const startMs = performance.now();
  app.renderer.draw(app.camera, alpha);
  recordFrame(app, scene, scene.pushMs + performance.now() - startMs);
  scene.pushMs = 0;
  scene.dirty = false;
  scene.drawnAlpha = alpha;
  scene.drawnCamera = app.camera;
  markFirstFrame(scene);
}

function pushSnapshot(app: App, scene: Scene, frame: SnapshotMessage): void {
  const startMs = performance.now();
  app.renderer.pushSnapshot(frame);
  scene.snapshotAtMs = performance.now();
  scene.pushMs += scene.snapshotAtMs - startMs;
  scene.dirty = true;
  app.tick = frame.tick;
}

function createScene(map: MapV1): Scene {
  return {
    map,
    size: null,
    fitted: false,
    snapshotAtMs: 0,
    pushMs: 0,
    dirty: true,
    drawnAlpha: -1,
    drawnCamera: null,
    nextSample: 0,
    firstFrameDrawn: null,
  };
}

export async function startApp(boot: Boot, doc: Document, start: Start): Promise<App> {
  const status = requireElement<HTMLElement>(doc, '#status');
  const { worker } = boot;
  const post = (msg: AppMessage, transfer: Transferable[] = []): void => worker.postMessage(msg, transfer);
  // The worker gets the map before WebGL setup, so both run at once. Nothing may await between the post and the listeners
  // below, or a fast worker's ready and spawn would find none.
  const { bytes, map } = await loadMap(boot, status);
  const agents = startAgents(start.tier, start.tierNamed);
  post({ type: 'init', seed: start.seed, tier: start.tier, map: bytes, checks: import.meta.env.DEV, agents }, [bytes]);
  const renderer = createWorldRenderer(requireElement<HTMLCanvasElement>(doc, '#world'), {
    backend: start.backend,
    release: (buffer) => post({ type: 'return', buffer }, [buffer]),
  });
  try {
    renderer.init();
  } catch (error) {
    fail(status, 'This browser cannot draw the town', error);
  }
  renderer.setMap(map);

  const scene = createScene(map);
  const listeners: StatsListener[] = [];
  const economyListeners: EconomyListener[] = [];
  let economy: EconomyMessage | null = null;
  const townListeners: TownListener[] = [];
  const selectListeners: SelectListener[] = [];
  let town: { layout: PlaceLayout; name: string } | null = null;
  const app: App = {
    renderer,
    worker,
    tier: start.tier,
    seed: start.seed,
    agents: 0,
    tick: 0,
    camera: { x: 0, y: 0, zoom: 1 },
    paused: start.paused,
    speed: 1,
    frameMs: [],
    firstFrame: new Promise((resolve) => {
      scene.firstFrameDrawn = resolve;
    }),
    setPaused(paused) {
      app.paused = paused;
      post({ type: paused ? 'pause' : 'resume' });
    },
    setSpeed(speed) {
      app.speed = speed;
      post({ type: 'speed', speed });
    },
    onStats(listener) {
      listeners.push(listener);
    },
    onEconomy(listener) {
      economyListeners.push(listener);
      if (economy) listener(economy);
    },
    redraw() {
      scene.dirty = true;
    },
    fit() {
      scene.fitted = false;
      fitTownToView(app, scene);
    },
    get map() {
      return scene.map;
    },
    opening: false,
    showTown(next, layout, name) {
      scene.map = next;
      renderer.setMap(next);
      app.fit();
      town = { layout, name };
      townListeners.forEach((listener) => listener(layout, name));
    },
    onTown(listener) {
      townListeners.push(listener);
      if (town) listener(town.layout, town.name);
    },
    selected: NO_ROW,
    select(row) {
      app.selected = row;
      selectListeners.forEach((listener) => listener(row));
    },
    onSelect(listener) {
      selectListeners.push(listener);
    },
  };

  // The page lifecycle resumes a hidden tab once it shows.
  const onReady = (agents: number): void => {
    app.agents = agents;
    performance.mark('sim:ready');
    if (!app.paused && doc.visibilityState === 'visible') post({ type: 'resume' });
  };
  const pushEconomy = (message: EconomyMessage): void => {
    economy = message;
    economyListeners.forEach((listener) => listener(message));
  };
  // checkpoint, the answer to pagehide, waits for M6's saves.
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerMessage>) => {
    if (data.type === 'snapshot') pushSnapshot(app, scene, data);
    else if (data.type === 'stats') listeners.forEach((listener) => listener(data.tick, data.systemMs));
    else if (data.type === 'ready') onReady(data.agents);
    else if (data.type === 'economy') pushEconomy(data);
  });
  const reportWorkerStopped = (detail?: string): void => {
    status.textContent = `The simulation stopped: ${detail || 'its worker did not start'}`;
  };
  worker.addEventListener('error', (event) => {
    event.preventDefault();
    reportWorkerStopped(event.message);
  });
  // An error can fire before this listener exists, while the entry chunk or map loads; boot keeps it.
  if (boot.failed) reportWorkerStopped();

  // Drawn inside the observer, so a resize never shows a blank frame.
  observeDeviceSize(requireElement<HTMLElement>(doc, '#view'), (width, height, dpr) => {
    renderer.resize(width, height, dpr);
    scene.size = width > 0 && height > 0 ? [width, height] : null;
    scene.dirty = true;
    fitTownToView(app, scene);
    drawFrame(app, scene, performance.now());
  });
  const onAnimationFrame = (nowMs: number): void => {
    drawFrame(app, scene, nowMs);
    requestAnimationFrame(onAnimationFrame);
  };
  requestAnimationFrame(onAnimationFrame);
  window.__app = app;
  return app;
}
