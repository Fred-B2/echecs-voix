// Bruitages synthétisés : aucun fichier son à télécharger.
export class Sound {
  enabled = true;
  ctx = null;

  /** À appeler depuis un geste de l'utilisateur (obligatoire sur iPhone). */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.5;
      this.out.connect(this.ctx.destination);
      const n = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, n, n);
      const d = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  get ready() { return this.enabled && this.ctx?.state === 'running'; }

  tone(freq, { at = 0, dur = 0.3, gain = 0.2, type = 'sine', to = freq } = {}) {
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise({ at = 0, dur = 0.2, gain = 0.3, type = 'bandpass', from = 1000, to = from, q = 1, attack = 0.003 } = {}) {
    const t = this.ctx.currentTime + at;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.4);
    s.stop(t + dur + 0.02);
  }

  move() {
    if (!this.ready) return;
    this.tone(170, { dur: 0.09, gain: 0.35, to: 90 });
    this.noise({ dur: 0.05, gain: 0.25, from: 1800 });
  }

  draw() {
    if (!this.ready) return;
    this.noise({ dur: 0.35, gain: 0.12, from: 2500, to: 7000, q: 4, attack: 0.05 });
    this.tone(2900, { at: 0.12, dur: 0.6, gain: 0.03 });
  }

  swing(heavy) {
    if (!this.ready) return;
    this.noise({ dur: heavy ? 0.36 : 0.24, gain: 0.35, from: heavy ? 300 : 600, to: heavy ? 1100 : 2600, q: 1.6, attack: 0.09 });
  }

  hit(heavy) {
    if (!this.ready) return;
    const f = heavy ? 0.6 : 1;
    [1210, 1873, 2741, 3967, 5230].forEach((x, i) => this.tone(x * f, { dur: 0.9 - i * 0.13, gain: 0.09 / (1 + i * 0.4), type: i ? 'sine' : 'triangle' }));
    this.tone(heavy ? 95 : 140, { dur: 0.28, gain: 0.6, to: 42 });
    this.noise({ dur: 0.09, gain: 0.6, type: 'highpass', from: 2200 });
  }

  /** Sifflement tournoyant de l'éventail en vol. */
  whirl(dur) {
    if (!this.ready) return;
    for (let at = 0; at < dur; at += 0.075) this.noise({ at, dur: 0.07, gain: 0.2, from: 900, to: 2000, q: 3, attack: 0.03 });
  }

  /** Lames de l'éventail qui se déploient. */
  fan() {
    if (!this.ready) return;
    for (let i = 0; i < 9; i++) {
      this.noise({ at: i * 0.022, dur: 0.035, gain: 0.3, from: 2600 + i * 420, q: 5 });
      this.tone(2300 + i * 170, { at: i * 0.022, dur: 0.12, gain: 0.03 });
    }
  }

  /** Corde d'arbalète : cran d'armement, puis détente. */
  cock() {
    if (!this.ready) return;
    for (const at of [0, 0.09, 0.18]) this.noise({ at, dur: 0.03, gain: 0.35, from: 1500, q: 4 });
  }

  twang() {
    if (!this.ready) return;
    this.tone(210, { dur: 0.35, gain: 0.45, type: 'triangle', to: 150 });
    this.noise({ dur: 0.06, gain: 0.5, from: 1900 });
    this.noise({ at: 0.02, dur: 0.22, gain: 0.25, from: 3200, to: 1200, q: 2 });
  }

  /** Huile épaisse qui coule, puis grésille. */
  pour(dur) {
    if (!this.ready) return;
    this.noise({ dur, gain: 0.4, type: 'lowpass', from: 700, to: 420, attack: 0.15 });
    for (let at = 0; at < dur; at += 0.06 + Math.random() * 0.05) this.tone(180 + Math.random() * 160, { at, dur: 0.07, gain: 0.09, to: 420 });
  }

  sizzle(dur) {
    if (!this.ready) return;
    this.noise({ dur, gain: 0.3, type: 'highpass', from: 4200, to: 7000, attack: 0.1 });
    for (let at = 0; at < dur * 0.9; at += 0.03 + Math.random() * 0.06) this.noise({ at, dur: 0.02, gain: 0.22, from: 2500 + Math.random() * 4000, q: 3 });
  }

  /** Choc sourd, sans métal : sabot ou boulet. */
  thud() {
    if (!this.ready) return;
    this.tone(120, { dur: 0.32, gain: 0.8, to: 36 });
    this.tone(420, { dur: 0.06, gain: 0.25, type: 'triangle', to: 160 });
    this.noise({ dur: 0.12, gain: 0.6, type: 'lowpass', from: 1800, to: 300 });
  }

  fuse(dur) {
    if (!this.ready) return;
    this.noise({ dur, gain: 0.14, type: 'highpass', from: 3500, to: 6500, attack: 0.04 });
  }

  cannon() {
    if (!this.ready) return;
    this.tone(105, { dur: 0.75, gain: 1, to: 26 });
    this.noise({ dur: 0.7, gain: 1, type: 'lowpass', from: 3200, to: 90 });
    this.noise({ at: 0.06, dur: 1.3, gain: 0.25, type: 'lowpass', from: 500, to: 60 });
  }

  shatter() {
    if (!this.ready) return;
    this.noise({ dur: 0.35, gain: 0.5, type: 'lowpass', from: 2600, to: 300 });
    for (let i = 0; i < 16; i++) {
      const at = 0.05 + Math.random() ** 1.5 * 0.95;
      this.noise({ at, dur: 0.03 + Math.random() * 0.05, gain: 0.32 * (1.1 - at), from: 900 + Math.random() * 3000, q: 6 });
    }
  }

  notify() {
    if (!this.ready) return;
    this.tone(523, { dur: 0.25, gain: 0.12 });
    this.tone(784, { at: 0.12, dur: 0.4, gain: 0.12 });
  }

  check() {
    if (!this.ready) return;
    this.tone(330, { dur: 0.3, gain: 0.14, type: 'triangle' });
    this.tone(311, { at: 0.14, dur: 0.5, gain: 0.14, type: 'triangle' });
  }
}
