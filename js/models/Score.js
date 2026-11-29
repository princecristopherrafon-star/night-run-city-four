
export default class Score {
  constructor() {
    this.best = 0;
    this.reset();
  }

  reset() {
    this.elapsed = 0;
    this.finished = false;
  }

  update(dt) {
    if (this.finished) return;

    const safeDelta = Math.max(0, Math.min(Number(dt) || 0, 0.1));
    this.elapsed += safeDelta;
  }

  finish() {
    this.finished = true;
    this.best = Math.max(this.best, this.elapsed);
    return this.best;
  }

  get seconds() {
    return Math.floor(this.elapsed);
  }

  get formattedTime() {
    const total = this.seconds;
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;

    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
}
