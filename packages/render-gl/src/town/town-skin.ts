import type { PlaceLayout } from '@nomos/sim-protocol/place';
import type { AtlasPage } from '../map/frames.ts';
import type { LifecycleOptions } from '../map/lifecycle.ts';
import type { PlaceCamera } from '../place/camera.ts';
import { createPlaceRenderer, type PlaceRenderer } from '../place/renderer.ts';
import type { Camera, TownPainter, TownView } from '../renderer/types.ts';
import { TownPeople } from './people.ts';
import { TownPips, addPipFrames, type PipSite } from './pips.ts';

const NO_SITES: readonly PipSite[] = [];

// The Town skin (owner request, 10 October 2026). It draws on its own canvas over the dots' one and hides that while
// it shows, so assistive tech meets one picture. A world px is an art px, so the dots' camera places the town as is.
export class TownSkin implements TownPainter {
  private readonly place: PlaceRenderer;
  private readonly frames: AtlasPage['frames'];
  private pips: TownPips;
  private readonly people: TownPeople;
  // The place renderer re-reads only a new camera object, so one is made per camera drawn.
  private camera: Camera | null;
  private placeCamera: PlaceCamera;
  private width: number;
  private height: number;
  private dpr: number;
  private shown: boolean;
  // Bound once for requestAnimationFrame.
  private readonly redrawSoon: FrameRequestCallback;

  // Sites are the shops and stalls that wear stock pips (M2.7).
  constructor(
    canvas: HTMLCanvasElement,
    layout: PlaceLayout,
    page: AtlasPage,
    options: LifecycleOptions = {},
    sites: readonly PipSite[] = NO_SITES,
  ) {
    this.place = createPlaceRenderer(canvas, options);
    this.frames = addPipFrames(page.frames);
    this.pips = new TownPips(layout, sites, this.frames);
    this.people = new TownPeople();
    this.camera = null;
    this.placeCamera = { x: 0, y: 0, scale: 1 };
    this.width = 0;
    this.height = 0;
    this.dpr = 0;
    this.shown = false;
    this.redrawSoon = this.redraw.bind(this);
    this.place.init();
    this.place.setAtlas({ image: page.image, frames: this.frames });
    // Before any agent, so a frame the atlas lacks throws while the town loads, never in a draw.
    this.setPlace(this.pips);
  }

  get canvas(): HTMLCanvasElement {
    return this.place.canvas;
  }

  // Sprites are made here, so a frame the atlas lacks throws here, never in a draw. Pips stay hidden until setPips.
  setLayout(layout: PlaceLayout, sites: readonly PipSite[] = NO_SITES): void {
    const pips = new TownPips(layout, sites, this.frames);
    this.setPlace(pips);
    this.pips = pips;
  }

  // Levels 0 to 3; past 3 hides the pip. Allocates nothing.
  setPips(levels: ArrayLike<number>): void {
    this.pips.setLevels(levels);
  }

  // A mark of the page, never of the blob (content rule 4). -1 rings none; setLayout keeps the row.
  setSelected(row: number): void {
    this.place.setMarked(row);
  }

  draw(camera: Camera, alpha: number, view: TownView): number | undefined {
    if (view.drawnSkin !== 'town') {
      this.show(false, view.canvas);
      return undefined;
    }
    this.show(true, view.canvas);
    const { retained } = view;
    this.matchCanvasSize(view);
    if (this.people.resizeTo(retained.count)) this.setPlace(this.pips);
    this.people.write(retained, alpha);
    if (camera !== this.camera) {
      this.camera = camera;
      this.placeCamera = { x: camera.x, y: camera.y, scale: camera.zoom };
    }
    this.place.draw(this.placeCamera);
    return retained.count;
  }

  dispose(): void {
    this.place.dispose();
  }

  // Taken again whenever the columns are remade; setPips rewrites the standing sprites in place.
  private setPlace(pips: TownPips): void {
    this.place.setPlace({ ...pips.layout, people: this.people.columns });
  }

  private redraw(): void {
    this.place.draw(this.placeCamera);
  }

  // Draws once more on the next frame: WebKit shows black for a WebGL frame drawn just after a resize, and a paused town
  // makes no other draw (10 October 2026).
  private matchCanvasSize(view: TownView): void {
    const { width, height } = view.canvas;
    if (width === this.width && height === this.height && view.dpr === this.dpr) return;
    this.width = width;
    this.height = height;
    this.dpr = view.dpr;
    this.place.resize(width, height, view.dpr);
    requestAnimationFrame(this.redrawSoon);
  }

  private show(shown: boolean, dots: HTMLCanvasElement): void {
    if (shown === this.shown) return;
    this.shown = shown;
    this.place.canvas.hidden = !shown;
    dots.style.visibility = shown ? 'hidden' : '';
  }
}
