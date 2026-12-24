import type { Site } from './site.ts';

// A rectangle with each corner cut `cuts` tiles along both edges. The line is 8-connected, so a 4-way flood cannot
// cross it.
export class Wall {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly cuts: number;
  readonly material: string;

  constructor(x0: number, y0: number, x1: number, y1: number, cuts: number, material: string) {
    this.x0 = x0;
    this.y0 = y0;
    this.x1 = x1;
    this.y1 = y1;
    this.cuts = cuts;
    this.material = material;
  }

  // 0 on the line and negative outside. Across a cut it counts steps along the edges, as a street at right angles to the
  // cut needs.
  measureInset(x: number, y: number): number {
    const left = x - this.x0;
    const right = this.x1 - x;
    const top = y - this.y0;
    const bottom = this.y1 - y;
    const inset = Math.min(left, right, top, bottom);
    if (this.cuts === 0) return inset;
    const cut = this.cuts;
    return Math.min(inset, left + top - cut, right + top - cut, left + bottom - cut, right + bottom - cut);
  }

  contains(x: number, y: number): boolean {
    return this.measureInset(x, y) > 0;
  }

  isOnLine(x: number, y: number): boolean {
    return this.measureInset(x, y) === 0;
  }

  reserve(site: Site): void {
    for (let y = this.y0; y <= this.y1; y++) {
      for (let x = this.x0; x <= this.x1; x++) {
        if (this.isOnLine(x, y) && !site.road[site.toCell(x, y)]) site.keep[site.toCell(x, y)] = 1;
      }
    }
  }
}
