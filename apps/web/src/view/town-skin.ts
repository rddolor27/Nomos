import { TownSkin } from '@nomos/render-gl/town';
import type { EconomyMessage } from '@nomos/sim-protocol';
import type { PlaceLayout, TownError, TownReply, TownRequest } from '@nomos/sim-protocol/place';
import { requireElement, type App } from '../app/app.ts';
import { loadTownAtlas } from './atlas.ts';
import { StockPips } from './stock-pips.ts';

// Lets the HUD and charts go first, yet a busy page still gets its town.
const IDLE_TIMEOUT_MS = 2000;

// Safari has no requestIdleCallback.
function runWhenIdle(run: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
  else setTimeout(run, 0);
}

function describeTownView(name: string): string {
  return `${name}, with every agent as a blob`;
}

function createTownCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.id = 'town';
  canvas.hidden = true;
  canvas.style.position = 'absolute';
  canvas.style.top = '0';
  canvas.style.left = '0';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', describeTownView('Highcourt'));
  return canvas;
}

// Its own map worker, so the map view's worker and world stay apart.
function requestTown(): Promise<PlaceLayout> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../map/map-worker.ts', import.meta.url), { type: 'module', name: 'map' });
    worker.addEventListener('message', ({ data }: MessageEvent<TownReply | TownError>) => {
      worker.terminate();
      if (data.type === 'town') resolve(data.layout);
      else reject(new Error(data.message));
    });
    worker.addEventListener('error', (event) => {
      worker.terminate();
      reject(new Error(event.message || 'the map worker did not start'));
    });
    const request: TownRequest = { type: 'town' };
    worker.postMessage(request);
  });
}

// Highcourt until the sim opens another town (M2.2c), with stock pips lit from each day's feed (M2.7).
class TownSkinMount {
  private readonly app: App;
  private readonly canvas: HTMLCanvasElement;
  private skin: TownSkin | null;
  private shown: { layout: PlaceLayout; name: string } | null;
  // No feed until the town's first day ends.
  private stock: StockPips;
  private feed: EconomyMessage | null;

  constructor(app: App, canvas: HTMLCanvasElement) {
    this.app = app;
    this.canvas = canvas;
    this.skin = null;
    this.shown = null;
    this.stock = new StockPips(app.map);
    this.feed = null;
    app.onTown(this.show.bind(this));
    app.onEconomy(this.onEconomy.bind(this));
    app.onSelect(this.select.bind(this));
  }

  async lend(): Promise<void> {
    const [home, page] = await Promise.all([requestTown(), loadTownAtlas()]);
    // Follows the dots' backend, so ?canvas draws both in Canvas2D.
    const backend = this.app.renderer.backend === 'canvas2d' ? 'canvas2d' : 'auto';
    const { shown } = this;
    const skin = new TownSkin(this.canvas, shown?.layout ?? home, page, { backend }, this.stock.sites);
    // The Canvas2D fallback draws on a clone, so the skin's own canvas is labelled.
    if (shown) skin.canvas.setAttribute('aria-label', describeTownView(shown.name));
    this.skin = skin;
    this.showStock();
    // A card may already be open.
    skin.setSelected(this.app.selected);
    this.app.renderer.setTown(skin);
    this.app.redraw();
  }

  private select(row: number): void {
    this.skin?.setSelected(row);
    this.app.redraw();
  }

  // A missing atlas frame throws here and keeps the old town. Its pips wait for the new town's first day.
  private show(layout: PlaceLayout, name: string): void {
    this.shown = { layout, name };
    const stock = new StockPips(this.app.map);
    this.skin?.setLayout(layout, stock.sites);
    this.stock = stock;
    this.feed = null;
    this.skin?.canvas.setAttribute('aria-label', describeTownView(name));
  }

  private onEconomy(message: EconomyMessage): void {
    if (message.days === 0) return;
    this.feed = message;
    this.showStock();
  }

  private showStock(): void {
    const { skin, feed } = this;
    if (skin === null || feed === null) return;
    skin.setPips(this.stock.read(feed));
    this.app.redraw();
  }
}

// Fetched in idle time after interactive (interfaces.md, The Town skin); until then, or if either fails, the town stays
// dots.
export function mountTownSkin(app: App): void {
  const canvas = createTownCanvas();
  requireElement(document, '#view').append(canvas);
  const mount = new TownSkinMount(app, canvas);
  runWhenIdle(() => {
    mount.lend().catch((error: unknown) => {
      console.error('The Town skin did not load, so the town stays dots:', error);
    });
  });
}
