import { observeDeviceSize } from '@nomos/render-gl';
import {
  LINE_COLOURS,
  MAP_CELL_PX,
  createMapRenderer,
  fitMapCamera,
  loadAtlasPage,
  panMapBy,
  zoomMapAt,
  type AtlasPage,
  type MapCamera,
  type MapRenderer,
  type MapView,
} from '@nomos/render-gl/map';
import type { PlaceError, PlaceReply, PlaceRequest } from '@nomos/sim-protocol/place';
import type { MapAppMessage, MapWorkerMessage, WorldMap } from '@nomos/sim-protocol/world-map';
import type { App } from '../app/app.ts';
import { buildCameraOn, goToGroups, mountGoTo, findPlaceInFocus, describePlace, findPlaceUnder, type PlaceInfo } from './goto.ts';
import { mountLabels, type Labels } from './labels.ts';
import { buildLegendRows, mountLegend } from './legend.ts';
import { HOME_PLACE, LiveTown } from './live-town.ts';
import { bindMapInput, zoomAtCentre, type MapInputTarget } from './map-input.ts';
import type { PlaceHost } from './place-view.ts';
import { OverflowMenu, addToolbarStyles, buildGroup, buildIconButton, zoomGroup } from '../panels/toolbar.ts';

// window.__map, for browser tests.
interface MapHook {
  open: boolean;
  view: MapView;
  // renderer.draw and labels.update.
  frameMs: number;
  camera: MapCamera | null;
  map: WorldMap | null;
}

declare global {
  interface Window {
    __map?: MapHook;
  }
}

interface Parts {
  section: HTMLElement;
  keys: HTMLElement;
  bar: HTMLElement;
  close: HTMLButtonElement;
  fit: HTMLButtonElement;
  zoomIn: HTMLButtonElement;
  zoomOut: HTMLButtonElement;
  flat: HTMLButtonElement;
  goTo: HTMLSelectElement;
  enter: HTMLButtonElement;
  status: HTMLElement;
  canvas: HTMLCanvasElement;
  labels: HTMLElement;
  legend: HTMLElement;
  info: HTMLElement;
}

interface PendingPlace {
  place: number;
  onReply: (reply: PlaceReply) => void;
  onFail: (why: string) => void;
  timer: ReturnType<typeof setTimeout>;
}

// The world, labels and camera outlive a closing; the renderer lives only while the map shows (Rulings 1 and 9).
interface MapPanel {
  readonly app: App;
  readonly parts: Parts;
  // Inert under the map (Ruling 8).
  readonly town: readonly HTMLElement[];
  readonly live: LiveTown;
  readonly hook: MapHook;
  readonly onFrame: FrameRequestCallback;
  canvas: HTMLCanvasElement;
  renderer: MapRenderer | null;
  returnFocus: HTMLElement | null;
  resumeTown: boolean;
  world: MapWorkerMessage | null;
  making: boolean;
  failure: string;
  notice: string;
  page: AtlasPage | null;
  pageFailed: boolean;
  labels: Labels | null;
  camera: MapCamera;
  fitted: boolean;
  flat: boolean;
  deviceWidth: number;
  deviceHeight: number;
  dpr: number;
  frameAsked: boolean;
  // Kept to build places on request.
  worker: Worker | null;
  pending: PendingPlace | null;
  // The place Enter opens, or -1.
  focus: number;
  focusCamera: MapCamera | null;
  focusView: MapView | null;
  // The town view covers the map, so the map draws nothing.
  placeOpen: boolean;
  // Bumped by every entry and close, so a view whose map closed while loading never opens.
  entries: number;
  host: PlaceHost | null;
}

// Cells, so a large world takes about 50 presses to cross.
const PAN_CELLS = 4;
// A place takes tens of ms, so this long means the worker is lost.
const PLACE_TIMEOUT_MS = 15_000;

const WATER = `#${LINE_COLOURS.water.toString(16).padStart(6, '0')}`;
// Label outlines and swatch edges keep text and dark country colours legible.
const CSS = `
#map { z-index: 2; background: ${WATER}; }
#map canvas { position: absolute; top: 0; left: 0; }
.map-labels { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.map-label { position: absolute; top: 0; left: 0; white-space: nowrap; font: 600 12px/1.2 system-ui, sans-serif;
  text-shadow: -1px -1px var(--ui-ink), 1px -1px var(--ui-ink), -1px 1px var(--ui-ink), 1px 1px var(--ui-ink); }
.map-country { font-size: 14px; letter-spacing: .12em; text-transform: uppercase; }
.map-legend { margin: 0; padding: 0; list-style: none; }
.map-swatch { display: inline-block; width: .8em; height: .8em; margin-right: .5em; outline: 1px solid var(--ui-text);
  vertical-align: -.05em; }
`;

const KEYS =
  'Arrow keys pan the map, the plus and minus keys or buttons zoom it, Home fits it to the view, and Escape closes it.';

let mapPanel: MapPanel | null = null;

export function openMap(app: App, returnFocus: HTMLElement): void {
  mapPanel ??= createPanel(app, returnFocus);
  show(mapPanel, returnFocus);
}

function make<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attributes: Record<string, string>,
  text = '',
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.textContent = text;
  return node;
}

function requireElementById(doc: Document, id: string): HTMLElement {
  const found = doc.getElementById(id);
  if (!found) throw new Error(`the page has no #${id}`);
  return found;
}

function buildParts(doc: Document): Parts {
  addToolbarStyles(doc);
  const style = doc.createElement('style');
  style.textContent = CSS;
  doc.head.append(style);
  const parts: Parts = {
    section: make(doc, 'section', {
      id: 'map',
      class: 'ui-view',
      'aria-label': 'Map of the world',
      'aria-describedby': 'map-keys map-status',
      tabindex: '0',
      hidden: '',
    }),
    keys: make(doc, 'p', { id: 'map-keys', hidden: '' }, KEYS),
    bar: make(doc, 'div', { class: 'ui-bar' }),
    close: buildIconButton(doc, '\u{2715}', 'Close map', 'btn btn-quiet'),
    fit: make(doc, 'button', { type: 'button', class: 'btn' }, 'Fit'),
    zoomIn: make(doc, 'button', { type: 'button', class: 'btn', 'aria-label': 'Zoom in' }, '+'),
    zoomOut: make(doc, 'button', { type: 'button', class: 'btn', 'aria-label': 'Zoom out' }, '\u{2212}'),
    flat: make(doc, 'button', { type: 'button', class: 'btn', 'aria-pressed': 'false' }, 'Countries'),
    goTo: make(doc, 'select', { 'aria-label': 'Go to a settlement', disabled: '' }),
    enter: make(doc, 'button', { type: 'button', class: 'btn btn-primary', hidden: '' }, 'Enter'),
    status: make(doc, 'p', { id: 'map-status', role: 'status' }),
    canvas: make(doc, 'canvas', { role: 'img', 'aria-label': 'Map of the countries; the legend after it lists each one' }),
    labels: make(doc, 'div', { class: 'map-labels', 'aria-hidden': 'true' }),
    legend: make(doc, 'div', {}),
    info: make(doc, 'div', { class: 'ui-info' }),
  };
  parts.goTo.append(make(doc, 'option', { value: '', disabled: '', hidden: '', selected: '' }, 'Go to…'));
  const { close, fit, zoomIn, zoomOut, flat, goTo, enter, status, legend } = parts;
  const more = new OverflowMenu(doc, 'map-more', flat);
  parts.bar.append(close, zoomGroup(doc, zoomOut, zoomIn, fit), goTo, more.root);
  parts.info.append(enter, buildGroup(doc, 'ui-panel', status, legend));
  parts.section.append(parts.keys, parts.bar, parts.canvas, parts.labels, parts.info);
  return parts;
}

// mapButton is where the town's way back to Highcourt goes beside.
function createPanel(app: App, mapButton: HTMLElement): MapPanel {
  const parts = buildParts(document);
  const town = [requireElementById(document, 'view'), requireElementById(document, 'hud')];
  town[0].after(parts.section);
  const panel: MapPanel = {
    app,
    parts,
    town,
    live: new LiveTown(app, { mapButton, status: requireElementById(document, 'status'), view: town[0] }, () => enterHome(panel)),
    hook: { open: false, view: 'country', frameMs: 0, camera: null, map: null },
    onFrame: () => {
      panel.frameAsked = false;
      drawNow(panel);
    },
    canvas: parts.canvas,
    renderer: null,
    returnFocus: null,
    resumeTown: false,
    world: null,
    making: false,
    failure: '',
    notice: '',
    page: null,
    pageFailed: false,
    labels: null,
    camera: { x: 0, y: 0, cellPx: MAP_CELL_PX[0] },
    fitted: false,
    flat: false,
    deviceWidth: 0,
    deviceHeight: 0,
    dpr: 1,
    frameAsked: false,
    worker: null,
    pending: null,
    focus: -1,
    focusCamera: null,
    focusView: null,
    placeOpen: false,
    entries: 0,
    host: null,
  };
  bindPanel(panel);
  loadPage(panel);
  window.__map = panel.hook;
  return panel;
}

function bindPanel(panel: MapPanel): void {
  const { parts } = panel;
  const refit = (): void => {
    fitMapToView(panel);
    requestDraw(panel);
  };
  const target: MapInputTarget = {
    zoom: (steps, deviceX, deviceY) => zoom(panel, steps, deviceX, deviceY),
    pan: (dxDevice, dyDevice) => setCamera(panel, panMapBy(panel.camera, dxDevice, dyDevice)),
    computeArrowPx: () => PAN_CELLS * panel.camera.cellPx,
    fit: refit,
    close: () => close(panel),
    tap: (deviceX, deviceY) => tapAt(panel, deviceX, deviceY),
  };
  parts.close.addEventListener('click', () => close(panel));
  parts.fit.addEventListener('click', refit);
  parts.zoomIn.addEventListener('click', () => zoomAtCentre(parts.section, target, 1));
  parts.zoomOut.addEventListener('click', () => zoomAtCentre(parts.section, target, -1));
  parts.flat.addEventListener('click', () => toggleFlat(panel));
  parts.enter.addEventListener('click', () => enter(panel, panel.focus, parts.enter));
  bindGoTo(panel, parts.goTo);
  // The section's drag captures the pointer, which would take a button's click or tap the map.
  for (const part of [parts.bar, parts.info]) part.addEventListener('pointerdown', (event) => event.stopPropagation());
  bindMapInput(parts.section, target);
  observeDeviceSize(parts.section, (width, height, dpr) => onSize(panel, width, height, dpr));
}

// The list keeps its keys; only Escape reaches the map.
function bindGoTo(panel: MapPanel, list: HTMLSelectElement): void {
  list.addEventListener('change', () => goTo(panel, Number(list.value)));
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') event.stopPropagation();
  });
}

function show(panel: MapPanel, returnFocus: HTMLElement): void {
  panel.returnFocus = returnFocus;
  if (!panel.hook.open) {
    panel.resumeTown = !panel.app.paused;
    if (panel.resumeTown) panel.app.setPaused(true);
    panel.notice = '';
    setTownInert(panel, true);
    panel.parts.section.hidden = false;
    panel.hook.open = true;
    panel.renderer = openRenderer(panel);
    if (panel.world && !panel.labels) mountWorld(panel, panel.world);
    if (!panel.world && !panel.making) makeWorld(panel);
    showStatus(panel);
    requestDraw(panel);
  }
  panel.parts.section.focus();
}

function close(panel: MapPanel): void {
  if (!panel.hook.open) return;
  panel.entries++;
  panel.placeOpen = false;
  panel.hook.open = false;
  panel.parts.section.hidden = true;
  closeRenderer(panel);
  setTownInert(panel, false);
  if (panel.resumeTown) panel.app.setPaused(false);
  panel.returnFocus?.focus();
}

function setTownInert(panel: MapPanel, inert: boolean): void {
  for (const part of panel.town) part.inert = inert;
}

// The map follows the town's backend, so ?canvas draws both in Canvas2D.
function openRenderer(panel: MapPanel): MapRenderer {
  const backend = panel.app.renderer.backend === 'canvas2d' ? 'canvas2d' : 'auto';
  const renderer = createMapRenderer(panel.canvas, { backend });
  renderer.init();
  if (panel.deviceWidth > 0 && panel.deviceHeight > 0) renderer.resize(panel.deviceWidth, panel.deviceHeight, panel.dpr);
  if (panel.world) renderer.setWorld(panel.world.map);
  if (panel.page) renderer.setAtlas(panel.page);
  renderer.setFlat(panel.flat);
  return renderer;
}

// dispose loses the context for good, so the next opening needs a fresh canvas (Ruling 1).
function closeRenderer(panel: MapPanel): void {
  const renderer = panel.renderer;
  if (!renderer) return;
  renderer.dispose();
  panel.renderer = null;
  panel.canvas = renderer.canvas.cloneNode(false) as HTMLCanvasElement;
  renderer.canvas.replaceWith(panel.canvas);
}

function makeWorld(panel: MapPanel): void {
  const worker = new Worker(new URL('./map-worker.ts', import.meta.url), { type: 'module', name: 'map' });
  panel.worker = worker;
  panel.making = true;
  panel.failure = '';
  worker.addEventListener('message', ({ data }: MessageEvent<MapWorkerMessage | PlaceReply | PlaceError>) => {
    onWorkerMessage(panel, data);
  });
  // The worker answers places with place-error itself, so only an error while the world is made is shown.
  worker.addEventListener('error', (event) => {
    if (!panel.making) return;
    event.preventDefault();
    worker.terminate();
    panel.worker = null;
    panel.making = false;
    panel.failure = event.message || 'its worker did not start';
    showStatus(panel);
  });
  const generate: MapAppMessage = { type: 'generate', seed: panel.app.seed, size: 'large' };
  worker.postMessage(generate);
}

// An unknown message is left alone.
function onWorkerMessage(panel: MapPanel, data: MapWorkerMessage | PlaceReply | PlaceError): void {
  if (data.type === 'place') acceptPlaceReply(panel, data);
  else if (data.type === 'place-error') failPlaceRequest(panel, data.place, data.message);
  else if (data.type === 'world') {
    panel.making = false;
    adoptWorld(panel, data);
  }
}

function acceptPlaceReply(panel: MapPanel, reply: PlaceReply): void {
  const pending = panel.pending;
  if (!pending || pending.place !== reply.place) return;
  clearTimeout(pending.timer);
  panel.pending = null;
  pending.onReply(reply);
}

function failPlaceRequest(panel: MapPanel, place: number, why: string): void {
  const pending = panel.pending;
  if (!pending || pending.place !== place) return;
  clearTimeout(pending.timer);
  panel.pending = null;
  pending.onFail(why);
}

// A new request drops the earlier callbacks, so a late reply lands nowhere.
function requestPlace(panel: MapPanel, place: number, onReply: PendingPlace['onReply'], onFail: PendingPlace['onFail']): void {
  if (panel.pending) clearTimeout(panel.pending.timer);
  panel.pending = null;
  if (!panel.worker) {
    onFail('the map worker has stopped');
    return;
  }
  const timer = setTimeout(() => failPlaceRequest(panel, place, 'the map worker did not answer'), PLACE_TIMEOUT_MS);
  panel.pending = { place, onReply, onFail, timer };
  const request: PlaceRequest = { type: 'place', place };
  panel.worker.postMessage(request);
}

function getPlaceHost(panel: MapPanel): PlaceHost {
  panel.host ??= {
    map: panel.parts.section,
    backend: panel.app.renderer.backend === 'canvas2d' ? 'canvas2d' : 'auto',
    request: (place, onReply, onFail) => requestPlace(panel, place, onReply, onFail),
    onLeave: () => {
      panel.placeOpen = false;
      requestDraw(panel);
    },
  };
  return panel.host;
}

function enter(panel: MapPanel, place: number, returnFocus: HTMLElement): void {
  if (!panel.world || panel.placeOpen || place < 0) return;
  const placeInfo = describePlace(panel.world.map, panel.world.names, place);
  if (placeInfo.kind === 'wonder') enterWonder(panel, placeInfo, returnFocus);
  else enterTown(panel, placeInfo);
}

// The town view, place pass and atlas are a chunk loaded on first entry.
function enterWonder(panel: MapPanel, info: PlaceInfo, returnFocus: HTMLElement): void {
  panel.placeOpen = true;
  const entry = ++panel.entries;
  import('./place-view.ts')
    .then(({ openPlace }) => {
      if (entry === panel.entries) openPlace(getPlaceHost(panel), info, returnFocus);
    })
    .catch((error: unknown) => {
      panel.placeOpen = false;
      requestDraw(panel);
      console.error(error);
    });
}

// The sim worker runs the ground the map worker writes (M2.2c). The live town needs no switch, and a map closed while the
// place is built opens nothing.
function enterTown(panel: MapPanel, info: PlaceInfo): void {
  const { live } = panel;
  if (info.place === live.place) {
    close(panel);
    return;
  }
  if (live.busy) return;
  const entry = ++panel.entries;
  panel.notice = `Opening ${info.name}…`;
  showStatus(panel);
  requestPlace(
    panel,
    info.place,
    (reply) => {
      if (entry !== panel.entries) return;
      if (reply.map === null) {
        failOpening(panel, `${info.name} could not be opened: its place has no ground.`);
        return;
      }
      panel.notice = '';
      live.open({ place: info.place, name: info.name, layout: reply.layout, ground: reply.map });
      close(panel);
    },
    (why) => failOpening(panel, `${info.name} could not be opened: ${why}`),
  );
}

// Works with the map closed.
function enterHome(panel: MapPanel): void {
  if (panel.world) enterTown(panel, describePlace(panel.world.map, panel.world.names, HOME_PLACE));
}

// The HUD's alert covers a closed map.
function failOpening(panel: MapPanel, why: string): void {
  panel.notice = why;
  showStatus(panel);
  panel.live.writeStatus(why);
}

// After a closing, the next show mounts it.
function adoptWorld(panel: MapPanel, world: MapWorkerMessage): void {
  panel.world = world;
  panel.hook.map = world.map;
  showStatus(panel);
  if (!panel.renderer) return;
  panel.renderer.setWorld(world.map);
  mountWorld(panel, world);
  requestDraw(panel);
}

// Labels are measured as they mount, so only while the map shows.
function mountWorld(panel: MapPanel, world: MapWorkerMessage): void {
  panel.labels = mountLabels(panel.parts.labels, world.map, world.names);
  mountLegend(panel.parts.legend, buildLegendRows(world.map, world.names));
  mountGoTo(panel.parts.goTo, goToGroups(world.map, world.names));
  fitMapToView(panel);
}

function tapAt(panel: MapPanel, deviceX: number, deviceY: number): void {
  if (!panel.world) return;
  const place = findPlaceUnder(panel.world.map, panel.camera, deviceX, deviceY, panel.dpr);
  if (place >= 0 && place === panel.focus) enter(panel, place, panel.parts.section);
  else if (place >= 0) goTo(panel, place);
}

// The Go to list resets, so it never names a place the view has left.
function goTo(panel: MapPanel, place: number): void {
  panel.parts.goTo.value = '';
  if (!panel.world || panel.deviceWidth === 0 || panel.deviceHeight === 0) return;
  panel.camera = buildCameraOn(panel.world.map, place, panel.deviceWidth, panel.deviceHeight, panel.dpr);
  requestDraw(panel);
}

function setCamera(panel: MapPanel, camera: MapCamera): void {
  panel.camera = camera;
  requestDraw(panel);
}

// Zooming past the closest step opens the place in reach.
function zoom(panel: MapPanel, steps: number, deviceX: number, deviceY: number): void {
  if (steps <= 0 || panel.camera.cellPx < MAP_CELL_PX[MAP_CELL_PX.length - 1]) {
    setCamera(panel, zoomMapAt(panel.camera, steps, deviceX, deviceY));
    return;
  }
  if (!panel.world) return;
  enter(panel, findPlaceUnder(panel.world.map, panel.camera, deviceX, deviceY, panel.dpr), panel.parts.section);
}

// Until the page atlas arrives, or if it never does, the flat Countries view draws (Ruling 4).
function loadPage(panel: MapPanel): void {
  const base = document.baseURI;
  loadAtlasPage(new URL('atlas/map.json', base).href, new URL('atlas/map.webp', base).href).then(
    (page) => {
      panel.page = page;
      panel.renderer?.setAtlas(page);
      requestDraw(panel);
    },
    () => {
      panel.pageFailed = true;
      showStatus(panel);
    },
  );
}

function describeStatus(panel: MapPanel): string {
  if (panel.failure) return `The map could not be made: ${panel.failure}`;
  if (!panel.world) return 'Making the map…';
  if (panel.notice) return panel.notice;
  const ready = `${panel.world.map.countries.capital.length} countries; the legend lists them.`;
  return panel.pageFailed ? `${ready} The map shows flat colours, as its art did not load.` : ready;
}

// Rewriting the same text would make some screen readers announce it again.
function showStatus(panel: MapPanel): void {
  const text = describeStatus(panel);
  if (panel.parts.status.textContent !== text) panel.parts.status.textContent = text;
}

function fitMapToView(panel: MapPanel): void {
  if (!panel.world || panel.deviceWidth === 0 || panel.deviceHeight === 0) return;
  panel.camera = fitMapCamera(panel.world.map.width, panel.world.map.height, panel.deviceWidth, panel.deviceHeight);
  panel.fitted = true;
}

function toggleFlat(panel: MapPanel): void {
  panel.flat = !panel.flat;
  panel.parts.flat.setAttribute('aria-pressed', String(panel.flat));
  panel.renderer?.setFlat(panel.flat);
  requestDraw(panel);
}

// Drawn inside the observer, so a resize never shows a blank frame.
function onSize(panel: MapPanel, width: number, height: number, dpr: number): void {
  panel.deviceWidth = width;
  panel.deviceHeight = height;
  panel.dpr = dpr;
  if (!panel.renderer || width === 0 || height === 0) return;
  panel.renderer.resize(width, height, dpr);
  if (!panel.fitted) fitMapToView(panel);
  drawNow(panel);
}

// Draws on demand.
function requestDraw(panel: MapPanel): void {
  if (panel.frameAsked) return;
  panel.frameAsked = true;
  requestAnimationFrame(panel.onFrame);
}

function updateFocus(panel: MapPanel, world: MapWorkerMessage, view: MapView): void {
  if (panel.camera === panel.focusCamera && view === panel.focusView) return;
  panel.focusCamera = panel.camera;
  panel.focusView = view;
  const focus = view === 'region' ? findPlaceInFocus(world.map, panel.camera, panel.deviceWidth, panel.deviceHeight, panel.dpr) : -1;
  if (focus === panel.focus) return;
  panel.focus = focus;
  const { enter, section } = panel.parts;
  // Hiding the focused button, as arrow keys on it pan the map, would drop focus to the page.
  if (focus < 0 && document.activeElement === enter) section.focus();
  enter.hidden = focus < 0;
  if (focus >= 0) enter.textContent = `Enter ${describePlace(world.map, world.names, focus).name}`;
}

function drawNow(panel: MapPanel): void {
  const { renderer, labels, world, camera, dpr } = panel;
  if (!renderer || !labels || !world || panel.placeOpen || panel.deviceWidth === 0 || panel.deviceHeight === 0) return;
  const startMs = performance.now();
  renderer.draw(camera);
  labels.update(camera, renderer.view, panel.deviceWidth / dpr, panel.deviceHeight / dpr, dpr);
  panel.hook.frameMs = performance.now() - startMs;
  panel.hook.view = renderer.view;
  panel.hook.camera = camera;
  updateFocus(panel, world, renderer.view);
}
