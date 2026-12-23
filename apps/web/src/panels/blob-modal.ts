import { BlobPortrait } from '@nomos/render-gl/place';
import { loadTownAtlas } from '../view/atlas.ts';
import './blob-modal.css';

export type CardRow = readonly [label: string, value: string];

// Percent.
export interface Need {
  name: string;
  percent: number;
}

// Already worded: panels/inspector.ts is the one module that may name a blob.
export interface BlobCard {
  name: string;
  // 0 to 95.
  look: number;
  now: readonly CardRow[];
  // A town that wanders has no needs and an empty personality.
  needs: readonly Need[];
  personality: string;
  facts: readonly CardRow[];
  more: readonly CardRow[];
}

const LOOK_NOTE = 'Looks are random at birth and change nothing in the sim.';
// Screen readers only.
const NEEDS_LABEL = 'Needs';
const PERSONALITY_LABEL = 'Personality';
const MORE_LABEL = 'More';
const CLOSE_LABEL = 'Close';
// CSS px per art px, then rounded to whole device px.
const PORTRAIT_CSS_SCALE = 3;
const NO_LOOK = -1;

function create<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

// Rewriting the same text would force a layout.
function write(node: Element, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

// Nodes are kept, so a refresh writes only what changed.
class RowList {
  readonly root: HTMLDListElement;

  constructor(doc: Document, className: string) {
    this.root = doc.createElement('dl');
    this.root.className = className;
  }

  fill(rows: readonly CardRow[]): void {
    const nodes = this.root.children;
    if (nodes.length !== 2 * rows.length) {
      const doc = this.root.ownerDocument;
      this.root.replaceChildren(...rows.flatMap(([label, value]) => [create(doc, 'dt', label), create(doc, 'dd', value)]));
      return;
    }
    rows.forEach(([label, value], row) => {
      write(nodes[2 * row], label);
      write(nodes[2 * row + 1], value);
    });
  }
}

// The percent says all the bar does, so the bar is aria-hidden.
class NeedBar {
  readonly root: HTMLElement;
  private readonly name: HTMLElement;
  private readonly level: HTMLElement;
  private readonly percent: HTMLElement;

  constructor(doc: Document) {
    this.name = create(doc, 'span', '', 'need-name');
    this.level = create(doc, 'span', '', 'need-level');
    this.percent = doc.createElement('span');
    const track = create(doc, 'span', '', 'need-track');
    track.setAttribute('aria-hidden', 'true');
    track.append(this.level);
    this.root = create(doc, 'div', '', 'need');
    // The spaces separate words where the text is read as one run.
    this.root.append(this.name, ' ', track, this.percent);
  }

  fill({ name, percent }: Need): void {
    const text = `${percent}%`;
    write(this.name, name);
    write(this.percent, text);
    if (this.level.style.width !== text) this.level.style.width = text;
  }
}

class Life {
  readonly root: HTMLDListElement;
  private readonly bars: NeedBar[];
  private readonly needs: HTMLElement;
  private readonly personality: HTMLElement;

  constructor(doc: Document) {
    this.bars = [];
    this.needs = create(doc, 'dd', '', 'needs');
    this.personality = doc.createElement('dd');
    this.root = doc.createElement('dl');
    this.root.className = 'life';
    this.root.hidden = true;
    this.root.append(create(doc, 'dt', NEEDS_LABEL), this.needs, create(doc, 'dt', PERSONALITY_LABEL), this.personality);
  }

  fill(needs: readonly Need[], personality: string): void {
    this.root.hidden = needs.length === 0 && personality === '';
    while (this.bars.length < needs.length) {
      const bar = new NeedBar(this.root.ownerDocument);
      this.bars.push(bar);
      this.needs.append(bar.root);
    }
    while (this.bars.length > needs.length) this.bars.pop()?.root.remove();
    needs.forEach((need, at) => this.bars[at].fill(need));
    write(this.personality, personality);
  }
}

// Not a true modal: camera, speed keys and Tab stay live. Focus moves in on open, and Escape closes it from anywhere and
// returns focus to the view.
export class BlobModal {
  private readonly view: HTMLElement;
  private readonly dialog: HTMLDialogElement;
  private readonly title: HTMLElement;
  private readonly picture: HTMLCanvasElement;
  private readonly now: RowList;
  private readonly life: Life;
  private readonly facts: RowList;
  private readonly more: RowList;
  private readonly disclosure: HTMLDetailsElement;
  private readonly scroller: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  // Null until the atlas arrives.
  private portrait: BlobPortrait | null;
  private look: number;
  // Look last drawn.
  private drawn: number;

  constructor(view: HTMLElement) {
    const doc = view.ownerDocument;
    this.view = view;
    this.portrait = null;
    this.look = NO_LOOK;
    this.drawn = NO_LOOK;
    this.title = create(doc, 'h2');
    this.title.id = 'blob-name';
    this.closeButton = create(doc, 'button', '×', 'btn btn-quiet');
    this.closeButton.type = 'button';
    this.closeButton.setAttribute('aria-label', CLOSE_LABEL);
    // aria-hidden, as the Look row says it; hidden until drawn.
    this.picture = doc.createElement('canvas');
    this.picture.setAttribute('aria-hidden', 'true');
    this.picture.hidden = true;
    this.now = new RowList(doc, 'now');
    this.life = new Life(doc);
    this.facts = new RowList(doc, 'facts');
    this.more = new RowList(doc, 'more-rows');
    this.disclosure = create(doc, 'details', '', 'more');
    this.scroller = create(doc, 'div', '', 'body');
    this.dialog = doc.createElement('dialog');
    this.dialog.id = 'blob-modal';
    this.dialog.setAttribute('aria-labelledby', this.title.id);
    this.dialog.append(this.buildHead(doc), this.buildBody(doc));
    view.append(this.dialog);
    this.bind();
    this.loadPortrait();
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  show(card: BlobCard): void {
    write(this.title, card.name);
    this.now.fill(card.now);
    this.life.fill(card.needs, card.personality);
    this.facts.fill(card.facts);
    this.more.fill(card.more);
    this.look = card.look;
    this.paint();
    if (this.dialog.open) return;
    this.dialog.show();
    this.closeButton.focus();
  }

  // Leaves focus alone, as when the town changes under it.
  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  // Returns focus to the view.
  hide(): void {
    if (!this.dialog.open) return;
    this.close();
    this.view.focus();
  }

  // Close comes right after the name, so the card's rows follow its focus.
  private buildHead(doc: Document): HTMLElement {
    const head = create(doc, 'div', '', 'head');
    head.append(this.picture, this.title, this.closeButton, this.now.root);
    return head;
  }

  private buildBody(doc: Document): HTMLElement {
    this.disclosure.append(create(doc, 'summary', MORE_LABEL), this.more.root, create(doc, 'p', LOOK_NOTE));
    this.scroller.append(this.life.root, this.facts.root, this.disclosure);
    return this.scroller;
  }

  private bind(): void {
    this.closeButton.addEventListener('click', () => this.hide());
    // More opens at the body's foot, maybe below the height cap, so scroll to it.
    this.disclosure.addEventListener('toggle', () => {
      if (this.disclosure.open) this.scroller.scrollTop = this.scroller.scrollHeight;
    });
    // The view's drag would capture the button's click, and its wheel zoom would take the card's scrolling.
    this.dialog.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.dialog.addEventListener('wheel', (event) => event.stopPropagation());
    // A handler that took Escape first, as the map's does, has prevented it, so the card stays.
    this.view.ownerDocument.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !this.dialog.open) return;
      event.preventDefault();
      this.hide();
    });
  }

  // A card shown before the atlas arrives gets its picture later; a failed load leaves it without one.
  private loadPortrait(): void {
    loadTownAtlas()
      .then((page) => {
        this.portrait = new BlobPortrait(this.picture, page);
        this.paint();
      })
      .catch((error: unknown) => console.error('The blob portrait did not load, so the card shows no picture:', error));
  }

  private paint(): void {
    if (!this.portrait || this.look === NO_LOOK || this.look === this.drawn) return;
    this.portrait.draw(this.look, PORTRAIT_CSS_SCALE, devicePixelRatio);
    this.drawn = this.look;
    this.picture.hidden = false;
  }
}
