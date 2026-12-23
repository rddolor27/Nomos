import { CANVAS2D_AGENT_CAP, mountSkinToggle, skinFromQuery, type SkinRenderer } from '@nomos/render-gl';
import type { Tier } from '@nomos/sim-protocol';
import { requireElement, type App } from '../app/app.ts';
import { SpeedBar, speedForKey } from './speed-bar.ts';

const REFRESH_MS = 250;
const TIER_LABELS: Record<Tier, string> = { phone: 'Phone tier', 'phone-plus': 'Phone-plus tier', desktop: 'Desktop tier' };

// A page's first Intl formatter sets up ICU, about 100 ms at the startup gate's phone CPU rate before the first frame,
// so the HUD groups digits itself.
export function formatCount(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

type Write = (text: string) => void;

// Layout, not script, dominates HUD cost, so a text node is written only when its text changes (load-memory.md §1).
function createTextWriter(node: Text): Write {
  let shown = node.data;
  return (text) => {
    if (text === shown) return;
    shown = text;
    node.data = text;
  };
}

// A readout holds only its value, so tests and screen readers get the number without its label.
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

// The toggle reaches the renderer through the app, so a paused view still redraws in the skin chosen.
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

// The map and its scene load only when asked for, in a chunk of their own (interfaces.md, In web).
function showMap(app: App, button: HTMLElement): void {
  import('../map/map-view.ts')
    .then(({ openMap }) => openMap(app, button))
    .catch((error: unknown) => console.error(error));
}

// Its name stays exactly "Map": the map's specs find it by that name, and it takes the focus back when the map closes.
function mapButton(doc: Document, app: App): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  button.textContent = 'Map';
  button.addEventListener('click', () => showMap(app, button));
  return button;
}

// A digit pressed on a HUD control picks a speed, as in the town view (view/camera-input.ts), so a click on a button
// does not leave the keys dead.
function bindSpeedKeys(root: HTMLElement, app: App, bar: SpeedBar): void {
  root.addEventListener('keydown', (event) => {
    const speed = speedForKey(event);
    if (speed === undefined) return;
    app.setSpeed(speed);
    bar.show(speed);
    event.preventDefault();
  });
}

// The developer readout, made for ?dev=1 only so it never crowds the row: each system's milliseconds a tick, and the
// frame's last.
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
  play.after(speedBar.root, mapButton(doc, app));
  bindSpeedKeys(root, app, speedBar);
  app.worker.addEventListener('error', () => speedBar.disable());
  const tick = createReadout(root, 'hud-tick', 'Tick ');
  const agents = createReadout(root, 'hud-agents');
  const tier = createReadout(root, 'hud-tier');
  const zoom = createReadout(root, 'hud-zoom');
  mountSkinToggle(root, createSkinRenderer(app), skinFromQuery(doc.location.search) ?? 'auto');
  const systems = dev ? new SystemRows(root, app) : null;
  // The status line stays last, after everything mounted here.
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
