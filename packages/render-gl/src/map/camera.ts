// x and y are the cell at the view's top-left, fractional; cellPx is whole device pixels per cell, from MAP_CELL_PX.
export interface MapCamera {
  x: number;
  y: number;
  cellPx: number;
}

export type MapView = 'country' | 'region';

// Steps past the first are multiples of 16, so both views draw their 8-px and 16-px tiles at whole scales.
export const MAP_CELL_PX: readonly number[] = [8, 16, 32, 48, 64, 96, 128];

// Region art needs a CSS pixel per art pixel, at 16 CSS px a cell; switching needs 15% past that, so a camera
// resting on the limit never flickers (R4).
const REGION_ENTER_CSS_PX = 18.4;
const REGION_STAY_CSS_PX = 13.6;

export function pickMapView(current: MapView, cellPx: number, dpr: number): MapView {
  if (cellPx < 16) return 'country';
  const limit = current === 'region' ? REGION_STAY_CSS_PX : REGION_ENTER_CSS_PX;
  return cellPx / dpr >= limit ? 'region' : 'country';
}

// A view too small for any step still gets the smallest.
export function fitMapCamera(width: number, height: number, deviceWidth: number, deviceHeight: number): MapCamera {
  let cellPx = MAP_CELL_PX[0];
  for (const step of MAP_CELL_PX) {
    if (step * width <= deviceWidth && step * height <= deviceHeight) cellPx = step;
  }
  return { x: (width - deviceWidth / cellPx) / 2, y: (height - deviceHeight / cellPx) / 2, cellPx };
}

export function zoomMapAt(camera: MapCamera, steps: number, deviceX: number, deviceY: number): MapCamera {
  const at = Math.max(0, MAP_CELL_PX.indexOf(camera.cellPx));
  const next = MAP_CELL_PX[Math.min(MAP_CELL_PX.length - 1, Math.max(0, at + steps))];
  const pointX = camera.x + deviceX / camera.cellPx;
  const pointY = camera.y + deviceY / camera.cellPx;
  return { x: pointX - deviceX / next, y: pointY - deviceY / next, cellPx: next };
}

// A positive delta moves the view right or down.
export function panMapBy(camera: MapCamera, dxDevice: number, dyDevice: number): MapCamera {
  return { x: camera.x + dxDevice / camera.cellPx, y: camera.y + dyDevice / camera.cellPx, cellPx: camera.cellPx };
}

// Draws snap to these whole device pixels, so each texel lands on whole pixels.
export function toDeviceCamera(camera: MapCamera): [number, number] {
  return [Math.round(camera.x * camera.cellPx), Math.round(camera.y * camera.cellPx)];
}
