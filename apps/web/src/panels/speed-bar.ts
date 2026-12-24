import { SPEEDS, type Speed } from '@nomos/sim-protocol';

// Scoped here, since the HUD mounts before the view's toolbar rules load.
const CSS = `
#speed { display: flex; }
#speed .btn { padding: 0 12px; border-radius: 0; }
#speed .btn + .btn { margin-left: -1px; }
#speed .btn:first-child { border-radius: var(--ui-r) 0 0 var(--ui-r); }
#speed .btn:last-child { border-radius: 0 var(--ui-r) var(--ui-r) 0; }
#speed .btn:focus-visible { z-index: 1; }
`;

const KEYS = new Map<string, Speed>(SPEEDS.map((speed, index): [string, Speed] => [String(index + 1), speed]));

// Ctrl, Cmd or Alt with a digit switches browser tabs, so those are left alone.
export function findSpeedForKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): Speed | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  return KEYS.get(event.key);
}

// show() follows a change made elsewhere, such as a key.
export class SpeedBar {
  readonly root: HTMLElement;
  private readonly buttons: HTMLButtonElement[];
  private shown: Speed | null;

  constructor(doc: Document, choose: (speed: Speed) => void) {
    const style = doc.createElement('style');
    style.textContent = CSS;
    doc.head.append(style);
    this.root = doc.createElement('div');
    this.root.id = 'speed';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Speed');
    this.buttons = SPEEDS.map((speed) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = `${speed}\u{00D7}`;
      button.addEventListener('click', () => {
        choose(speed);
        this.show(speed);
      });
      return button;
    });
    this.root.append(...this.buttons);
    this.shown = null;
  }

  show(speed: Speed): void {
    if (speed === this.shown) return;
    this.shown = speed;
    SPEEDS.forEach((value, index) => this.buttons[index].setAttribute('aria-pressed', String(value === speed)));
  }

  disable(): void {
    for (const button of this.buttons) button.disabled = true;
  }
}
