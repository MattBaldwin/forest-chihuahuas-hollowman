/** Follows a value as a weight on a spring would: a little late, and a little past it. */
export class Spring {
  at = 0;
  rate = 0;
  private readonly stiff: number;
  private readonly damp: number;
  /** `quick`: how fast (1/s). `loose`: 1 stops dead on the value; less goes past it first. */
  constructor(quick: number, loose: number) {
    this.stiff = quick * quick;
    this.damp = 2 * quick * loose;
  }
  to(value: number, dt: number): number {
    for (let left = dt; left > 1e-6; left -= 0.004) {
      const h = Math.min(left, 0.004);
      this.rate += (this.stiff * (value - this.at) - this.damp * this.rate) * h;
      this.at += this.rate * h;
    }
    return this.at;
  }
  set(value: number): void {
    this.at = value;
    this.rate = 0;
  }
}
