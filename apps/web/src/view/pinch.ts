const PINCH_STEP = 1.25;

// Fed every pointer event, so positions are fresh when a second pointer lands.
export class Pinch {
  // Client px.
  midX = 0;
  midY = 0;
  private readonly points = new Map<number, [number, number]>();
  private reference = 0;

  get active(): boolean {
    return this.points.size === 2;
  }

  pressPointer(pointer: number, x: number, y: number): void {
    if (this.points.size === 2) return;
    this.points.set(pointer, [x, y]);
    if (this.points.size === 2) this.reference = this.measure();
  }

  // 1 spread by a quarter, -1 closed by a fifth, else 0.
  move(pointer: number, x: number, y: number): number {
    const point = this.points.get(pointer);
    if (!point) return 0;
    point[0] = x;
    point[1] = y;
    if (!this.active) return 0;
    const distance = this.measure();
    // Two pointers that landed on one spot have no distance yet.
    if (this.reference === 0) {
      this.reference = distance;
      return 0;
    }
    const ratio = distance / this.reference;
    if (ratio < PINCH_STEP && ratio > 1 / PINCH_STEP) return 0;
    this.reference = distance;
    return ratio > 1 ? 1 : -1;
  }

  releasePointer(pointer: number): void {
    this.points.delete(pointer);
  }

  // Also sets the midpoint.
  private measure(): number {
    const [a, b] = this.points.values();
    this.midX = (a[0] + b[0]) / 2;
    this.midY = (a[1] + b[1]) / 2;
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
}
