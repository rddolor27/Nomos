import { MAP_CELL_PX, type MapCamera } from '@nomos/render-gl/map';
import { TIER_NAMES, WONDER_NAMES, type WorldMap } from '@nomos/sim-protocol/world-map';

// A place is settlement p, or wonder p minus the settlement count.
export interface PlaceInfo {
  place: number;
  name: string;
  // Or 'wonder'.
  kind: string;
  // '' outside any country.
  country: string;
}

export interface GoToGroup {
  country: string;
  places: { id: number; name: string }[];
}

// CSS px a cell, close enough to follow streets (owner, 9 October 2026).
const CLOSE_CSS_PX = 64;
// At least 12 CSS px where cells are under 8.
const TAP_CELLS = 1.5;
const TAP_CSS_PX = 12;

// names is the countries, then settlements by id. Countries list the capital first, then by size.
export function goToGroups(map: WorldMap, names: readonly string[]): GoToGroup[] {
  const countries = map.countries.capital.length;
  const groups: GoToGroup[] = [];
  for (let k = 1; k <= countries; k++) {
    const capital = map.countries.capital[k - 1];
    const places = [{ id: capital, name: names[countries + capital] }];
    map.settlements.country.forEach((owner, id) => {
      if (owner === k && id !== capital) places.push({ id, name: names[countries + id] });
    });
    groups.push({ country: names[k - 1], places });
  }
  return groups;
}

export function mountGoTo(select: HTMLSelectElement, groups: readonly GoToGroup[]): void {
  const doc = select.ownerDocument;
  for (const group of groups) {
    const optgroup = doc.createElement('optgroup');
    optgroup.label = group.country;
    for (const place of group.places) {
      const option = doc.createElement('option');
      option.value = String(place.id);
      option.textContent = place.name;
      optgroup.append(option);
    }
    select.append(optgroup);
  }
  select.disabled = false;
}

// A tie goes to the lower step, showing more land.
function pickCloseStep(dpr: number): number {
  const want = CLOSE_CSS_PX * dpr;
  let best = MAP_CELL_PX[0];
  for (const step of MAP_CELL_PX) {
    if (Math.abs(step - want) < Math.abs(best - want)) best = step;
  }
  return best;
}

export function countPlaces(map: WorldMap): number {
  return map.settlements.cell.length + map.wonders.cell.length;
}

function findPlaceCell(map: WorldMap, place: number): number {
  const settlements = map.settlements.cell.length;
  return place < settlements ? map.settlements.cell[place] : map.wonders.cell[place - settlements];
}

export function buildCameraOn(map: WorldMap, place: number, deviceWidth: number, deviceHeight: number, dpr: number): MapCamera {
  const cellPx = pickCloseStep(dpr);
  const cell = findPlaceCell(map, place);
  const x = (cell % map.width) + 0.5 - deviceWidth / cellPx / 2;
  const y = Math.floor(cell / map.width) + 0.5 - deviceHeight / cellPx / 2;
  return { x, y, cellPx };
}

// -1 when out of reach; a tie goes to the lower place.
export function findPlaceUnder(map: WorldMap, camera: MapCamera, deviceX: number, deviceY: number, dpr: number): number {
  const reach = Math.max(TAP_CELLS, (TAP_CSS_PX * dpr) / camera.cellPx);
  const x = camera.x + deviceX / camera.cellPx;
  const y = camera.y + deviceY / camera.cellPx;
  let best = -1;
  let bestSquared = reach * reach;
  for (let place = 0; place < countPlaces(map); place++) {
    const cell = findPlaceCell(map, place);
    const dx = (cell % map.width) + 0.5 - x;
    const dy = Math.floor(cell / map.width) + 0.5 - y;
    if (dx * dx + dy * dy < bestSquared) {
      best = place;
      bestSquared = dx * dx + dy * dy;
    }
  }
  return best;
}

export function findPlaceInFocus(map: WorldMap, camera: MapCamera, deviceWidth: number, deviceHeight: number, dpr: number): number {
  return findPlaceUnder(map, camera, deviceWidth / 2, deviceHeight / 2, dpr);
}

function getCountryName(names: readonly string[], country: number): string {
  return country > 0 ? names[country - 1] : '';
}

// names holds the countries, then settlements.
export function describePlace(map: WorldMap, names: readonly string[], place: number): PlaceInfo {
  const { settlements, wonders } = map;
  if (place < settlements.cell.length) {
    return {
      place,
      name: names[map.countries.capital.length + place],
      kind: TIER_NAMES[settlements.tier[place]],
      country: getCountryName(names, settlements.country[place]),
    };
  }
  const k = place - settlements.cell.length;
  const wonder = WONDER_NAMES[wonders.kind[k]].replaceAll('-', ' ');
  const name = wonder[0].toUpperCase() + wonder.slice(1);
  return { place, name, kind: 'wonder', country: getCountryName(names, map.country[wonders.cell[k]]) };
}
