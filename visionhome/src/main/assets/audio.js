// Sonido generado por codigo (sin archivos): efectos y musica de fondo.
let ctx = null, master = null;
export function audio() {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
    } catch (e) { ctx = null; }
  }
  if (ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* nada */ } }
  return ctx;
}
function env(g, t, a, d, peak) {
  g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
export function tone(freq, dur, type, vol, when, dest) {
  const a = audio(); if (!a) return;
  const t = when || a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
  env(g, t, 0.01, dur, vol || 0.2); o.connect(g); g.connect(dest || master);
  o.start(t); o.stop(t + dur + 0.05);
}
let noiseBuf = null;
function noise(dur, vol, hp, when, dest) {
  const a = audio(); if (!a) return;
  const t = when || a.currentTime;
  if (!noiseBuf) { const n = Math.floor(a.sampleRate * 0.4); noiseBuf = a.createBuffer(1, n, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2); }
  const s = a.createBufferSource(); s.buffer = noiseBuf;
  const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp || 800;
  const g = a.createGain(); g.gain.value = vol || 0.3;
  s.connect(f); f.connect(g); g.connect(dest || master); s.start(t, 0, Math.min(dur, 0.4));
}
export const sfx = {
  shot() { noise(0.18, 0.5, 600); tone(110, 0.14, 'square', 0.25); },
  hit() { tone(880, 0.12, 'triangle', 0.25); tone(1320, 0.18, 'sine', 0.18, audio() && audio().currentTime + 0.05); },
  miss() { tone(160, 0.1, 'sine', 0.12); },
  pick() { tone(520, 0.07, 'triangle', 0.18); },
  drop() { tone(300, 0.09, 'triangle', 0.18); },
  place() { tone(420, 0.08, 'square', 0.12); tone(630, 0.1, 'triangle', 0.14, audio() && audio().currentTime + 0.06); },
  grate() { noise(0.09, 0.22, 2500); },
  ding() { tone(1568, 0.5, 'sine', 0.3); tone(2093, 0.6, 'sine', 0.2, audio() && audio().currentTime + 0.12); },
  good() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', 0.22, audio() && audio().currentTime + i * 0.09)); },
  bad() { tone(200, 0.3, 'sawtooth', 0.14); tone(150, 0.4, 'sawtooth', 0.14, audio() && audio().currentTime + 0.18); },
};

// Musica alegre original (estilo pizzeria) generada con osciladores.
const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
const CH = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]];            // Do, La menor, Fa, Sol
const LEAD = [
  [72, 0, 67, 64, 67, 0, 64, 60], [69, 0, 64, 60, 64, 0, 69, 72], [65, 69, 72, 69, 65, 0, 69, 65], [67, 71, 74, 71, 67, 0, 71, 67],
  [76, 72, 67, 72, 76, 0, 72, 67], [76, 72, 69, 72, 76, 0, 72, 69], [77, 72, 69, 72, 77, 0, 72, 69], [74, 71, 67, 71, 74, 72, 0, 0],
];
export class Music {
  constructor() { this.on = false; this.timer = 0; this.step = 0; this.next = 0; this.bpm = 138; this.gain = null; }
  start() {
    const a = audio(); if (!a || this.on) return;
    this.on = true; this.step = 0; this.next = a.currentTime + 0.1;
    this.gain = a.createGain(); this.gain.gain.value = 0.55; this.gain.connect(master);
    this.timer = setInterval(() => this.pump(), 40);
  }
  stop() {
    this.on = false; clearInterval(this.timer);
    if (this.gain) { try { this.gain.disconnect(); } catch (e) { /* nada */ } this.gain = null; }
  }
  pump() {
    const a = audio(); if (!a || !this.on) return;
    const dt = 60 / this.bpm / 2;                                   // corchea
    while (this.next < a.currentTime + 0.25) {
      const s = this.step % 64, bar = Math.floor(s / 8), k = s % 8, t = this.next, ch = CH[bar % 4];
      const lead = LEAD[bar][k];
      if (lead) tone(hz(lead), dt * 1.7, 'triangle', 0.16, t, this.gain);
      if (k % 4 === 0) tone(hz(ch[0] - 12 + (k === 4 ? 7 : 0)), dt * 3, 'sine', 0.3, t, this.gain);      // bajo: raiz y quinta
      if (k % 2 === 1) { tone(hz(ch[1]), dt * 0.9, 'square', 0.04, t, this.gain); tone(hz(ch[2]), dt * 0.9, 'square', 0.04, t, this.gain); }
      if (k % 2 === 0) noise(0.04, 0.05, 6000, t, this.gain);                                               // charles
      this.next += dt; this.step++;
    }
  }
}
