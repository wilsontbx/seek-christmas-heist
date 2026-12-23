// Tiny synthesized sound effects (no audio files needed).
let ctx = null;
let enabled = false;

function tone(freq, dur, { type = 'sine', vol = 0.15, when = 0, to = null } = {}) {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sfx = {
  get on() {
    return enabled;
  },
  enable() {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume();
    enabled = true;
  },
  disable() {
    enabled = false;
  },
  tick: () => tone(1400, 0.035, { type: 'square', vol: 0.04 }),
  whoosh: () => tone(250, 0.45, { type: 'triangle', vol: 0.12, to: 1100 }),
  chime: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.6, { type: 'triangle', vol: 0.12, when: i * 0.11 })),
  swap: () => {
    tone(660, 0.15, { type: 'triangle', vol: 0.12 });
    tone(990, 0.25, { type: 'triangle', vol: 0.12, when: 0.12 });
  },
  boom: () => tone(140, 1.4, { type: 'sawtooth', vol: 0.22, to: 35 }),
  siren: () => {
    for (let i = 0; i < 3; i++) {
      tone(520, 0.45, { type: 'sawtooth', vol: 0.07, when: i * 0.9, to: 880 });
      tone(880, 0.45, { type: 'sawtooth', vol: 0.07, when: i * 0.9 + 0.45, to: 520 });
    }
  },
  fanfare: () =>
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i === 5 ? 0.9 : 0.22, { type: 'square', vol: 0.06, when: i * 0.16 })),
};
