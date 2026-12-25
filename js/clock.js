// Horloge des animations : tout avance par update(dt), ce qui permet ralentis, avance rapide et tests image par image.
export const ease = {
  linear: (t) => t,
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
};

export class Clock {
  tweens = new Set();
  speed = 1; // avance rapide demandée par le joueur
  slow = 1; // ralenti d'impact

  tween(duration, step = () => {}, curve = ease.inOut) {
    return new Promise((resolve) => {
      this.tweens.add({ t: 0, duration, step, curve, resolve });
    });
  }

  wait(duration) { return this.tween(duration); }

  get busy() { return this.tweens.size > 0; }

  update(dt) {
    const scaled = dt * this.speed * this.slow;
    for (const tw of [...this.tweens]) {
      tw.t += scaled;
      const k = tw.duration > 0 ? Math.min(1, tw.t / tw.duration) : 1;
      tw.step(tw.curve(k));
      if (k === 1) { this.tweens.delete(tw); tw.resolve(); }
    }
    return scaled;
  }

  /** Abandonne les animations en cours sans exécuter leur suite. */
  clear() { this.tweens.clear(); this.speed = 1; this.slow = 1; }
}
