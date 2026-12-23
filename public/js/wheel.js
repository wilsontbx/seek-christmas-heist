// Canvas spin wheel. Spins are described by plain data (makeSpin) so the GM console
// and the display can play the exact same animation and land on the same result.
import { randInt } from './util.js';

const COLORS = ['#b3261e', '#1f6f43', '#c9962b', '#7f1d1d', '#2f855a', '#a16207'];
const TAU = Math.PI * 2;

export function makeSpin(n) {
  return {
    target: randInt(n),
    offset: 0.2 + Math.random() * 0.6,
    spins: 6 + randInt(3),
    duration: 5200 + randInt(1400),
  };
}

export class Wheel {
  constructor(canvas, { onTick } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.entries = [];
    this.rot = 0;
    this.win = -1;
    this.onTick = onTick;
  }

  setEntries(entries) {
    this.entries = entries;
    this.rot = 0;
    this.win = -1;
    this.draw();
  }

  finalRot(s) {
    const seg = TAU / this.entries.length;
    return 1.5 * Math.PI - (s.target + s.offset) * seg + s.spins * TAU;
  }

  indexAt(rot) {
    const n = this.entries.length;
    let a = (1.5 * Math.PI - rot) % TAU;
    if (a < 0) a += TAU;
    return Math.floor(a / (TAU / n)) % n;
  }

  jumpTo(s) {
    this.rot = this.finalRot(s);
    this.win = s.target;
    this.draw();
  }

  spin(s) {
    return new Promise((resolve) => {
      const end = this.finalRot(s);
      const t0 = performance.now();
      let last = -1;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        this.rot = end;
        this.win = s.target;
        this.draw();
        resolve(s.target);
      };
      // rAF pauses in hidden tabs — make sure the spin always completes.
      setTimeout(finish, s.duration + 400);
      const step = (now) => {
        if (finished) return;
        const p = Math.min(1, (now - t0) / s.duration);
        const e = 1 - Math.pow(1 - p, 4);
        this.rot = end * e;
        const idx = this.indexAt(this.rot);
        if (idx !== last) {
          last = idx;
          this.onTick?.();
        }
        this.draw();
        if (p < 1) requestAnimationFrame(step);
        else finish();
      };
      requestAnimationFrame(step);
    });
  }

  draw() {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const size = c.clientWidth || 400;
    if (c.width !== Math.round(size * dpr)) c.width = c.height = Math.round(size * dpr);
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const n = this.entries.length;
    if (!n) return;
    const r = size / 2;
    const seg = TAU / n;
    ctx.save();
    ctx.translate(r, r);

    for (let i = 0; i < n; i++) {
      const start = this.rot + i * seg;
      let color = COLORS[i % COLORS.length];
      if (i === n - 1 && n % COLORS.length === 1 && n > 1) color = COLORS[2];
      const isWin = i === this.win;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r - 6, start, start + seg);
      ctx.closePath();
      ctx.fillStyle = isWin ? '#ffd54a' : color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 2;
      ctx.stroke();

      const label = this.entries[i].length > 18 ? this.entries[i].slice(0, 17) + '…' : this.entries[i];
      const fs = Math.max(11, Math.min(r * 0.085, seg * r * 0.38));
      ctx.save();
      const mid = (((start + seg / 2) % TAU) + TAU) % TAU;
      const flip = mid > Math.PI / 2 && mid < 1.5 * Math.PI; // keep left-half labels upright
      ctx.rotate(flip ? mid + Math.PI : mid);
      ctx.textAlign = flip ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${fs}px system-ui, -apple-system, Segoe UI, sans-serif`;
      ctx.fillStyle = isWin ? '#3b1d00' : '#fff';
      ctx.shadowColor = isWin ? 'transparent' : 'rgba(0,0,0,.45)';
      ctx.shadowBlur = 3;
      ctx.fillText(label, flip ? -(r - 20) : r - 20, 0);
      ctx.restore();
    }

    // rim + hub
    ctx.beginPath();
    ctx.arc(0, 0, r - 4, 0, TAU);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#e5b94e';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.13, 0, TAU);
    ctx.fillStyle = '#0f2a1d';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#e5b94e';
    ctx.stroke();
    ctx.font = `${r * 0.13}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🎁', 0, r * 0.01);
    ctx.restore();
  }
}
