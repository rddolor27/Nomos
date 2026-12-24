import { CANVAS2D_AGENT_CAP, mountSkinToggle, readSkinFromQuery, type SkinRenderer } from '@nomos/render-gl';
import type { Tier } from '@nomos/sim-protocol';
import { requireElement, type App } from '../app/app.ts';
import { SpeedBar, findSpeedForKey } from './speed-bar.ts';

const REFRESH_MS = 250;
const TIER_LABELS: Record<Tier, string> = { phone: 'Phone tier', 'phone-plus': 'Phone-plus tier', desktop: 'Desktop tier' };

// Not Intl: a first formatter sets up ICU, about 100 ms at the startup gate's phone CPU rate before the first frame.
export function formatCount(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

type Write = (text: string) => void;

// Layout dominates HUD cost, so text is written only when it changes (load-memory.md §1).
function createTextWriter(node: Text): Write {
  let shown = node.data;
  return (text) => {
    if (text === shown) return;
    shown = text;
    node.data = text;
  };
}

// The value alone, so tests and screen readers get it without the label.
function createReadout(root: HTMLElement, id: string, label = ''): Write {
  const doc = root.ownerDocument;
  const value = doc.createElement('span');
  value.id = id;
  const text = doc.createTextNode('');
  value.append(text);
  const item = doc.createElement('span');
  item.append(label, value);
  root.append(item);
  return createTextWriter(text);
}

function insertTermRow(list: HTMLElement, name: string, before: Element | null): Write {
  const doc = list.ownerDocument;
  const term = doc.createElement('dt');
  term.textContent = name;
  const text = doc.createTextNode('');
  const value = doc.createElement('dd');
  value.append(text);
  const item = doc.createElement('div');
  item.append(term, value);
  list.insertBefore(item, before);
  return createTextWriter(text);
}

function formatMs(ms: number): string {
  return `${ms.toFixed(2)} ms`;
}

export function computeFrameMedianMs(frameMs: readonly number[]): number {
  if (frameMs.length === 0) return 0;
  return [...frameMs].sort((a, b) => a - b)[frameMs.length >> 1];
}

function formatAgentCount(app: App): string {
  const total = formatCount(app.agents);
  if (app.renderer.backend !== 'canvas2d') return `${total} agents`;
  return `${formatCount(Math.min(CANVAS2D_AGENT_CAP, app.agents))} of ${total} agents shown (no WebGL2)`;
}

function bindPlay(play: HTMLButtonElement, app: App): void {
  const label = (): void => {
    play.textContent = app.paused ? 'Play' : 'Pause';
  };
  play.addEventListener('click', () => {
    app.setPaused(!app.paused);
    label();
  });
  app.worker.addEventListener('error', () => {
    play.disabled = true;
  });
  label();
  play.disabled = false;
}

// Through the app, so a paused view still redraws.
function createSkinRenderer(app: App): SkinRenderer {
  return {
    setSkin(skin) {
      const drawn = app.renderer.setSkin(skin);
      app.redraw();
      return drawn;
    },
    setLod(policy) {
      app.renderer.setLod(policy);
      app.redraw();
    },
  };
}

// Loaded on demand (interfaces.md, In web).
function showMap(app: App, button: HTMLElement): void {
  import('../map/map-view.ts')
    .then(({ openMap }) => openMap(app, button))
    .catch((error: unknown) => console.error(error));
}

// Stays exactly "Map": the map's specs find it by name, and focus returns to it.
function createMapButton(doc: Document, app: App): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  button.textContent = 'Map';
  button.addEventListener('click', () => showMap(app, button));
  return button;
}

// So a digit still picks a speed after a click leaves focus on a button.
function bindSpeedKeys(root: HTMLElement, app: App, bar: SpeedBar): void {
  root.addEventListener('keydown', (event) => {
    const speed = findSpeedForKey(event);
    if (speed === undefined) return;
    app.setSpeed(speed);
    bar.show(speed);
    event.preventDefault();
  });
}

// ?dev=1 only; milliseconds.
class SystemRows {
  private readonly app: App;
  private readonly list: HTMLElement;
  private readonly frame: Write;
  private readonly frameRow: Element | null;
  private readonly rows = new Map<string, Write>();
  private latest: Record<string, number> = {};

  constructor(root: HTMLElement, app: App) {
    this.app = app;
    this.list = root.ownerDocument.createElement('dl');
    this.list.id = 'hud-systems';
    root.append(this.list);
    this.frame = insertTermRow(this.list, 'frame', null);
    this.frameRow = this.list.lastElementChild;
    app.onStats((_tick, systemMs) => {
      this.latest = systemMs;
    });
  }

  refresh(): void {
    for (const [name, ms] of Object.entries(this.latest)) {
      let write = this.rows.get(name);
      if (!write) {
        write = insertTermRow(this.list, name, this.frameRow);
        this.rows.set(name, write);
      }
      write(formatMs(ms));
    }
    this.frame(formatMs(computeFrameMedianMs(this.app.frameMs)));
  }
}

export function mountHud(root: HTMLElement, app: App, dev: boolean): void {
  const doc = root.ownerDocument;
  const play = requireElement<HTMLButtonElement>(doc, '#play');
  bindPlay(play, app);
  const speedBar = new SpeedBar(doc, (speed) => app.setSpeed(speed));
  play.after(speedBar.root, createMapButton(doc, app));
  bindSpeedKeys(root, app, speedBar);
  app.worker.addEventListener('error', () => speedBar.disable());
  const tick = createReadout(root, 'hud-tick', 'Tick ');
  const agents = createReadout(root, 'hud-agents');
  const tier = createReadout(root, 'hud-tier');
  const zoom = createReadout(root, 'hud-zoom');
  mountSkinToggle(root, createSkinRenderer(app), readSkinFromQuery(doc.location.search) ?? 'auto');
  const systems = dev ? new SystemRows(root, app) : null;
  // The status line stays last.
  root.append(requireElement(doc, '#status'));

  const refresh = (): void => {
    tick(formatCount(app.tick));
    agents(formatAgentCount(app));
    tier(TIER_LABELS[app.tier]);
    zoom(`Zoom ${app.camera.zoom}×`);
    speedBar.show(app.speed);
    systems?.refresh();
  };
  refresh();
  setInterval(refresh, REFRESH_MS);
}
