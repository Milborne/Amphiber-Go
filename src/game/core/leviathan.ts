// Cycle starts with a lock on the player. A missed pulse never locks the fight.
export class Leviathan {
  health = 3;
  elapsed = 0;
  target = 0;
  hit = false;
  get vulnerable() {
    return this.elapsed >= 2 && this.elapsed < 4.5 && !this.hit;
  }
  get width() {
    return 30 + (3 - this.health) * 6;
  }
  advance(dt: number, x: number) {
    if (this.elapsed === 0) this.target = x;
    const previous = this.elapsed;
    this.elapsed += dt;
    const impact =
      previous < 1.65 && this.elapsed >= 1.65 && Math.abs(x - this.target) < this.width + 11;
    if (this.elapsed >= 5) {
      this.elapsed = 0;
      this.hit = false;
    }
    return impact;
  }
  pulse(charged: boolean) {
    if (!charged || !this.vulnerable) return false;
    this.health--;
    this.hit = true;
    return true;
  }
}
