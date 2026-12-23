import { parseMap, type AppMessage, type MapV1, type WorkerMessage } from '@nomos/sim-protocol';
import type { PlaceLayout } from '@nomos/sim-protocol/place';
import type { App } from '../app/app.ts';

// The page starts in it (M2.2c Ruling 1).
export const HOME_PLACE = 0;
const HOME_NAME = 'Highcourt';

// ground is .nmap bytes, which go to the sim worker.
export interface TownEntry {
  place: number;
  name: string;
  layout: PlaceLayout;
  ground: ArrayBuffer;
}

export interface TownParts {
  mapButton: HTMLElement;
  status: HTMLElement;
  view: HTMLElement;
}

type OpenedMessage = Extract<WorkerMessage, { type: 'opened' }>;

// The ground is parsed before the bytes are transferred away.
interface Asked {
  readonly entry: TownEntry;
  readonly map: MapV1;
  opened: OpenedMessage | null;
}

// Placed right after the Map button, so a phone's scrolling row shows it unscrolled.
class TownBar {
  private readonly view: HTMLElement;
  private readonly name: HTMLElement;
  private readonly home: HTMLButtonElement;

  constructor(parts: TownParts, onHome: () => void) {
    const doc = parts.view.ownerDocument;
    this.view = parts.view;
    this.name = doc.createElement('span');
    this.name.id = 'hud-town';
    this.name.setAttribute('aria-live', 'polite');
    this.home = doc.createElement('button');
    this.home.type = 'button';
    this.home.className = 'btn';
    this.home.textContent = `Back to ${HOME_NAME}`;
    this.home.addEventListener('click', onHome);
    parts.mapButton.after(this.home, this.name);
  }

  show(name: string, away: boolean): void {
    this.name.textContent = name;
    // Hiding a focused button drops focus to the page.
    if (!away && this.home.ownerDocument.activeElement === this.home) this.view.focus();
    this.home.hidden = !away;
    this.name.hidden = !away;
  }
}

// Switching sends the sim worker open, then shows the new ground and layout only once the new town's first snapshot is
// in, so no frame draws one town's blobs on another's ground (M2.2c).
export class LiveTown {
  private readonly app: App;
  private readonly parts: TownParts;
  private readonly goHome: () => void;
  private bar: TownBar | null;
  private current: number;
  private asked: Asked | null;
  // So a line something else wrote stays.
  private written: string;

  // Only the map holds the places, so goHome asks it.
  constructor(app: App, parts: TownParts, goHome: () => void) {
    this.app = app;
    this.parts = parts;
    this.goHome = goHome;
    this.bar = null;
    this.current = HOME_PLACE;
    this.asked = null;
    this.written = '';
    app.worker.addEventListener('message', this.onMessage.bind(this));
  }

  get place(): number {
    return this.current;
  }

  get busy(): boolean {
    return this.asked !== null;
  }

  // The HUD's alert also reports a stopped simulation, so only its own words are overwritten.
  writeStatus(text: string): void {
    const { status } = this.parts;
    const shown = status.textContent;
    if (shown === text || (shown !== '' && shown !== this.written)) return;
    status.textContent = text;
    this.written = text;
  }

  open(entry: TownEntry): void {
    const { app } = this;
    this.asked = { entry, map: parseMap(entry.ground), opened: null };
    app.opening = true;
    this.writeStatus(`Opening ${entry.name}…`);
    const message: AppMessage = { type: 'open', place: entry.place, map: entry.ground };
    app.worker.postMessage(message, [entry.ground]);
  }

  private goHomeIfIdle(): void {
    if (this.asked === null) this.goHome();
  }

  private onMessage({ data }: MessageEvent<WorkerMessage>): void {
    const { asked } = this;
    if (asked === null) return;
    if (data.type === 'opened') {
      this.handleOpened(asked, data);
      return;
    }
    // Every snapshot before opened is of the town left.
    const { opened } = asked;
    if (data.type === 'snapshot' && opened !== null && data.tick >= opened.tick) this.arrive(asked, opened);
  }

  // Another place than asked means the sim refused it.
  private handleOpened(asked: Asked, opened: OpenedMessage): void {
    if (opened.place === asked.entry.place) {
      asked.opened = opened;
      return;
    }
    this.asked = null;
    this.app.opening = false;
    this.writeStatus(`${asked.entry.name} could not be opened.`);
  }

  private arrive(asked: Asked, opened: OpenedMessage): void {
    const { app } = this;
    const { entry } = asked;
    this.asked = null;
    this.current = entry.place;
    app.opening = false;
    app.agents = opened.agents;
    this.writeStatus('');
    this.bar ??= new TownBar(this.parts, this.goHomeIfIdle.bind(this));
    this.bar.show(entry.name, entry.place !== HOME_PLACE);
    app.showTown(asked.map, entry.layout, entry.name);
  }
}
