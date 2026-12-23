// Audience display — put this window on the projector / TV. Read-only, mirrors the GM console.
import { subscribe } from './store.js';
import { Wheel } from './wheel.js';
import { sfx } from './sfx.js';
import { $, esc, randInt } from './util.js';
import { CHAOS_TYPES, DEFAULT_HEIST } from './data.js';
import { findP, tag, giftLabel, currentPid, screenTitle, stats, r2Turn } from './shared.js';

let S = null;
let shownOverlay = null;
let shownToast = null;
let firstLoad = true;
let toastTimer = null;
const prevGift = {};
const changedUntil = {};
const timers = [];

subscribe(
  (s) => {
    S = s;
    render();
    firstLoad = false;
  },
  (ok) => $('#conn').classList.toggle('bad', !ok),
);

// ---------------------------------------------------------------- render
function render() {
  document.body.dataset.phase = S.phase === 'round3' ? `round3-${S.r3.step}` : S.phase;
  const t = screenTitle(S);
  $('#hdr').innerHTML =
    S.phase === 'setup' ? '' : `<div class="brand">🎄 The Great Christmas Heist</div><h1>${esc(t.title)}</h1><p>${esc(t.sub)}</p>`;
  $('#stage').innerHTML = stageHTML();
  $('#ring').innerHTML = ringHTML();
  renderOverlay();
  renderToast();
}

function miniCard(c, variant) {
  const icon = variant === 'heist' ? c.icon : (CHAOS_TYPES[c.type]?.icon ?? '🃏');
  return `<div class="mini-card ${variant}"><div class="mc-icon">${icon}</div><div><div class="mc-title">${esc(c.title)}</div><div class="mc-text">${esc(c.text)}</div></div></div>`;
}

function stageHTML() {
  const n = S.players.length;
  switch (S.phase) {
    case 'setup':
      return `<div class="splash"><div class="kicker">🎁 10–12 players · 30–45 minutes 🎁</div>
        <h1>The Great<br><span>Christmas Heist</span></h1>
        <p class="tagline">Choose wisely. Trust nobody.<br>Nothing is yours until the game is over.</p></div>`;
    case 'round1': {
      const r = S.r1;
      if (!r.locked) return `<div class="stage-k">Round 1</div><h2>Draw your number<br>from the bowl 🥣</h2>`;
      if (r.idx < r.order.length) {
        const p = findP(S, r.order[r.idx]);
        return `<div class="stage-k">Now choosing · ${r.idx + 1} of ${r.order.length}</div><div class="turn-num">#${p.number}</div>
          <h2>${esc(p.name)}</h2><p>Pick a gift from the centre and unwrap it!</p>`;
      }
      return `<div class="stage-k">Round 1 complete</div><h2>Everyone has a gift.</h2><p class="ominous">…for now.</p>`;
    }
    case 'round2': {
      const r = S.r2;
      if (r.idx >= r.order.length) return `<div class="stage-k">Round 2 complete</div><h2>Everyone has had a turn.</h2>`;
      const p = findP(S, r.order[r.idx]);
      return `<div class="stage-k">${(() => { const t = r2Turn(r); return t.laps > 1 ? `Lap ${t.lap} of ${t.laps} · ${t.k} of ${t.per}` : `Turn ${r.idx + 1} of ${r.order.length}`; })()}${S.settings?.chaosDeck === 'app' ? ` · ${r.deck.length} Chaos Cards left` : ''}</div>
        <div class="turn-num">#${p.number}</div><h2>${esc(p.name)}</h2>
        ${r.card ? miniCard(r.card, 'chaos') : S.settings?.chaosDeck === 'app' ? '<p>Draw a Chaos Card…</p>' : '<p>Draw a card and read it aloud — then make your move…</p>'}`;
    }
    case 'round3': {
      const r = S.r3;
      if (r.step === 'photo') return `<div class="photo-stage">📸<h2>Group photo time!</h2><p>Hold up your gifts and smile.</p></div>`;
      if (r.ended) return `<div class="stage-k">The heist is over</div><h2>${r.miracle ? '🌟 A Christmas Miracle 🌟' : 'No more cards.'}</h2>`;
      const c = r.current;
      const k = `<div class="stage-k heist">Heist draw ${r.draws.length + 1} of ${r.maxDraws ?? 5} · no protection applies</div>`;
      if (!c) return `${k}<h2>Who’s next?</h2><p>Drawing a number from the bowl…</p>`;
      const p = findP(S, c.playerId);
      const card = c.cardId ? (S.heistDefs ?? DEFAULT_HEIST).find((x) => x.id === c.cardId) : null;
      const judge = c.judge ? findP(S, c.judge) : null;
      return `${k}<div class="turn-num heist">#${p.number}</div><h2>${esc(p.name)}</h2>${card ? miniCard(card, 'heist') : '<p>Draw a Heist Card…</p>'}
        ${judge ? `<p class="judge-line">⚖️ Judge: <b>${esc(tag(judge))}</b></p>` : ''}`;
    }
    case 'final': {
      const st = stats(S);
      return `<div class="stage-k">It’s official</div><h2>🎄 Merry Christmas! 🎄</h2>
        <ul class="stats">
          <li><b>${st.exchanges}</b> betrayals &amp; exchanges</li>
          ${st.topGift ? `<li>Most wanted: <b>${esc(st.topGift.gift?.label)}</b> (${st.topGift.n}×)</li>` : ''}
          ${st.topVictim ? `<li>Most betrayed: <b>${esc(st.topVictim.player?.name)}</b> (${st.topVictim.n}×)</li>` : ''}
        </ul>`;
    }
  }
  return '';
}

function ringHTML() {
  if (S.phase === 'setup' || !S.players.length) return '';
  const n = S.players.length;
  const cur = currentPid(S);
  const now = Date.now();
  return S.players
    .map((p, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const x = 50 + 42 * Math.cos(a);
      const y = 50 + 40 * Math.sin(a);
      if (!firstLoad && prevGift[p.id] !== undefined && prevGift[p.id] !== p.giftId) changedUntil[p.id] = now + 2500;
      prevGift[p.id] = p.giftId;
      const changed = (changedUntil[p.id] || 0) > now;
      const g = giftLabel(S, p);
      const kept = (p.kept || []).map((k) => CHAOS_TYPES[k.type]?.icon ?? '🃏').join(' ');
      return `<div class="tile ${p.id === cur ? 'current' : ''} ${changed ? 'changed' : ''}" style="left:${x}%;top:${y}%">
        ${p.number != null ? `<div class="tile-num">${p.number}</div>` : ''}
        <div class="tile-name">${esc(p.name)}</div>
        <div class="tile-gift">${g ? `🎁 ${esc(g)}` : '<span class="dim">no gift yet</span>'}</div>
        ${kept ? `<div class="tile-kept">${kept}</div>` : ''}</div>`;
    })
    .join('');
}

// ---------------------------------------------------------------- overlays
function clearTimers() {
  while (timers.length) clearTimeout(timers.pop());
}
const later = (ms, fn) => timers.push(setTimeout(fn, ms));

function renderOverlay() {
  const o = S.overlay;
  const el = $('#overlay');
  if (!o) {
    if (shownOverlay) {
      clearTimers();
      el.className = '';
      el.innerHTML = '';
      shownOverlay = null;
    }
    return;
  }
  if (o.id === shownOverlay) return;
  shownOverlay = o.id;
  clearTimers();
  const animate = !firstLoad;
  el.className = `show kind-${o.kind}${animate ? '' : ' no-anim'}`;
  el.innerHTML = overlayHTML(o);

  switch (o.kind) {
    case 'wheel': {
      const w = new Wheel(el.querySelector('canvas'), { onTick: () => sfx.tick() });
      w.setEntries(o.entries);
      const done = () => {
        el.querySelector('.wheel-result').innerHTML = `🎯 ${esc(o.entries[o.target])}`;
        el.querySelector('.wheel-result').classList.add('show');
      };
      if (animate) w.spin(o).then(() => (sfx.chime(), done()));
      else (w.jumpTo(o), done());
      break;
    }
    case 'card':
      if (animate) {
        sfx.whoosh();
        later(900, () => (o.variant === 'heist' ? sfx.boom() : sfx.chime()));
      }
      break;
    case 'gift':
      if (animate) (sfx.fanfare(), confetti(el));
      break;
    case 'heist':
      if (animate) (sfx.siren(), later(2600, () => sfx.boom()));
      break;
    case 'picked':
      if (animate) o.names.forEach((_, i) => later(600 + i * 700, () => sfx.tick()));
      if (animate) later(600 + o.names.length * 700, () => sfx.boom());
      break;
    case 'shuffled':
      if (animate) (sfx.swap(), later(400, () => sfx.chime()));
      break;
    case 'final':
      if (animate) (sfx.fanfare(), confetti(el), later(1500, () => confetti(el)));
      break;
    case 'announce':
      if (animate) sfx.chime();
      break;
    case 'coin': {
      const res = el.querySelector('.ov-result');
      const coin = el.querySelector('.coin');
      if (!animate) {
        coin.classList.remove('spinning');
        res.textContent = o.result.toUpperCase();
        res.classList.add('show');
        break;
      }
      later(1800, () => {
        coin.classList.remove('spinning');
        coin.querySelector('.coin-face').textContent = o.result === 'Heads' ? '👑' : '🎄';
        res.textContent = o.result.toUpperCase();
        res.classList.add('show');
        sfx.chime();
      });
      break;
    }
    case 'dice': {
      const face = el.querySelector('.die');
      const res = el.querySelector('.ov-result');
      if (!animate) {
        face.textContent = o.result;
        res.classList.add('show');
        break;
      }
      for (let i = 0; i < 18; i++) later(i * 85, () => ((face.textContent = 1 + randInt(6)), sfx.tick()));
      later(18 * 85 + 50, () => {
        face.textContent = o.result;
        face.classList.add('landed');
        res.classList.add('show');
        sfx.chime();
      });
      break;
    }
    case 'rps': {
      const big = el.querySelector('.rps-count');
      if (!animate) {
        big.textContent = 'SHOOT!';
        break;
      }
      ['Rock…', 'Paper…', 'Scissors…', 'SHOOT!'].forEach((w, i) =>
        later(400 + i * 800, () => {
          big.textContent = w;
          big.classList.remove('pop');
          void big.offsetWidth;
          big.classList.add('pop');
          i === 3 ? sfx.boom() : sfx.tick();
        }),
      );
      break;
    }
  }
}

function overlayHTML(o) {
  switch (o.kind) {
    case 'announce':
      return `<div class="ov-box">${o.title ? `<h1>${esc(o.title)}</h1>` : ''}${o.text ? `<p class="quote">${esc(o.text)}</p>` : ''}</div>`;
    case 'card':
      return `<div class="flip ${o.variant}"><div class="flip-inner">
          <div class="face face-back"><div class="back-art">${o.variant === 'heist' ? '🚨<br>HEIST' : '🃏<br>CHAOS'}</div></div>
          <div class="face face-front"><div class="cf-type">${esc(o.typeLabel)}</div><div class="cf-icon">${o.icon}</div>
            <div class="cf-title">${esc(o.title)}</div><div class="cf-text">${esc(o.text)}</div></div>
        </div></div><div class="drawn-by">Drawn by <b>${esc(o.by)}</b></div>`;
    case 'wheel':
      return `<h2 class="wheel-title">${esc(o.title)}</h2>
        <div class="wheel-wrap big"><div class="pointer"></div><canvas></canvas></div>
        <div class="wheel-result"></div>`;
    case 'gift':
      return `<div class="ov-box gift-box"><div class="gift-emoji">🎁</div><div class="stage-k">#${esc(o.number)} ${esc(o.name)} unwrapped…</div>
        <h1>${esc(o.label)}</h1></div>`;
    case 'coin':
      return `<div class="coin spinning"><div class="coin-face">🪙</div></div><div class="ov-result"></div>`;
    case 'dice':
      return `<div class="die">🎲</div><div class="ov-result">🎲 ${esc(o.result)}</div>`;
    case 'rps':
      return `<div class="ov-box"><div class="rps-hands">✊ ✋ ✌️</div><div class="rps-count">Get ready…</div></div>`;
    case 'photo':
      return `<div class="photo-banner">📸 Say cheese! Hold up your gifts! 🎄</div>`;
    case 'heist':
      return `<div class="heist-box"><div class="siren">🚨</div><h1>${esc(o.title)}</h1><p class="quote">${esc(o.text)}</p>
        <div class="heist-sub">Round 3 — The Final Heartbreak</div></div>`;
    case 'picked':
      return `<div class="ov-box"><div class="stage-k">${esc(o.kicker ?? `🎲 Rolled ${o.roll}`)}</div><h1>${esc(o.title ?? 'The dice have chosen…')}</h1>
        <div class="chosen">${o.names.map((n, i) => `<span class="chosen-chip" style="animation-delay:${0.6 + i * 0.7}s">${esc(n)}</span>`).join('')}</div>
        <p class="quote chosen-sub" style="animation-delay:${0.8 + o.names.length * 0.7}s">${esc(o.sub ?? 'Your gifts are about to be shuffled.')}</p></div>`;
    case 'shuffled':
      return `<div class="ov-box"><h1>${esc(o.title || '🔀 Gifts shuffled!')}</h1><table class="shuffle-table ${o.rows.length > 7 ? 'many' : ''}">${o.rows
        .map((r, i) => `<tr style="animation-delay:${0.3 + i * (o.rows.length > 7 ? 0.18 : 0.35)}s"><td>${esc(r.name)}</td><td>now has</td><td><b>🎁 ${esc(r.gift)}</b></td><td class="dim">from ${esc(r.from)}</td></tr>`)
        .join('')}</table></div>`;
    case 'final':
      return `<div class="ov-box"><div class="gift-emoji">🎄</div><h1>Final Ownership</h1>
        <p class="quote">The heist is over. What you hold is yours.<br>Group photo time! 📸</p></div>`;
  }
  return '';
}

function renderToast() {
  const t = S.toast;
  if (!t || t.id === shownToast) return;
  shownToast = t.id;
  if (firstLoad) return;
  const el = $('#toast');
  el.textContent = t.text;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  sfx.swap();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 8000);
}

function confetti(root) {
  const colors = ['#e53935', '#ffd54a', '#43a047', '#ffffff', '#c9962b'];
  for (let i = 0; i < 90; i++) {
    const s = document.createElement('i');
    s.className = 'confetti';
    s.style.left = `${Math.random() * 100}%`;
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = `${Math.random() * 0.8}s`;
    s.style.animationDuration = `${2.2 + Math.random() * 1.8}s`;
    s.style.transform = `rotate(${Math.random() * 360}deg)`;
    root.appendChild(s);
    setTimeout(() => s.remove(), 5000);
  }
}

// ---------------------------------------------------------------- chrome: snow, sound, fullscreen
(function snow() {
  const c = $('#snow');
  const ctx = c.getContext('2d');
  let W, H;
  const resize = () => ((W = c.width = innerWidth), (H = c.height = innerHeight));
  resize();
  addEventListener('resize', resize);
  const flakes = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.6, s: 0.3 + Math.random() * 0.9, d: Math.random() * 6 }));
  (function loop() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    for (const f of flakes) {
      f.y += f.s;
      f.d += 0.01;
      f.x += Math.sin(f.d) * 0.4;
      if (f.y > H + 5) ((f.y = -5), (f.x = Math.random() * W));
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 7);
      ctx.fill();
    }
    requestAnimationFrame(loop);
  })();
})();

$('#btn-sound').addEventListener('click', (e) => {
  if (sfx.on) sfx.disable();
  else (sfx.enable(), sfx.chime());
  e.currentTarget.textContent = sfx.on ? '🔊 Sound on' : '🔇 Sound off';
});
$('#btn-fs').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
addEventListener('keydown', (e) => {
  if (e.key === 'f') $('#btn-fs').click();
  if (e.key === 'Escape' && !document.fullscreenElement) $('#overlay').className = ''; // local dismiss
});
let idle;
addEventListener('mousemove', () => {
  document.body.classList.add('mouse');
  clearTimeout(idle);
  idle = setTimeout(() => document.body.classList.remove('mouse'), 2500);
});
