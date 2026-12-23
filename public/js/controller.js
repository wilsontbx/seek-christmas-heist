// GM Console — runs the game, tracks every exchange, and drives the display.
import { PHASES, CHAOS_TYPES, DEFAULT_CHAOS, DEFAULT_HEIST, HEIST_ACTIONS, SCRIPT, SAMPLE_NAMES, HOUSE_RULES } from './data.js';
import { Wheel, makeSpin } from './wheel.js';
import { loadLocal, loadRemote, save } from './store.js';
import { $, esc, rid, shuffle, randInt } from './util.js';
import { findP, findG, tag, giftLabel, currentPid, realExchanges, stats, r2Turn } from './shared.js';

let S;
const ui = { view: 'game', wheelText: '', wheelTitle: 'Spin the wheel!', annTitle: '', annText: '' };

// ---------------------------------------------------------------- state
function fresh(prevRev = 0) {
  return {
    rev: Math.max(Date.now(), prevRev + 1),
    phase: 'setup',
    setupNames: '',
    cardDefs: DEFAULT_CHAOS.map((c) => ({ keep: false, ...c, id: rid() })),
    heistDefs: DEFAULT_HEIST.map((c) => ({ ...c })),
    migrations: ['deck-v2', 'draws-5'],
    settings: { chaosDeck: 'physical' },
    players: [],
    gifts: [],
    history: [],
    r1: { locked: false, order: [], idx: 0 },
    r2: { order: [], idx: 0, deck: [], discard: [], card: null },
    r3: freshR3(),
    overlay: null,
    toast: null,
  };
}
const R3_DRAWS = 5; // default number of Heist draws in Round 3
const freshR3 = () => ({ step: 'photo', deck: [], bowl: [], draws: [], current: null, ended: false, miracle: false, maxDraws: R3_DRAWS });

function commit() {
  save(S);
  render();
}

const P = (id) => findP(S, id);
const G = (id) => findG(S, id);
const gl = (id) => giftLabel(S, P(id)) || 'no gift';
const roundNo = () => ({ round1: 1, round2: 2, round3: 3 })[S.phase] ?? 0;
const val = (sel) => $(sel)?.value || '';
const useAppDeck = () => S.settings?.chaosDeck === 'app';
const heistDef = (id) => S.heistDefs.find((c) => c.id === id);

function showOverlay(kind, data = {}) {
  S.overlay = { id: rid(), kind, t: Date.now(), ...data };
}
function toast(text) {
  S.toast = { id: rid(), text };
}

// ---------------------------------------------------------------- exchanges
const swapMoves = (a, b) => [
  { giftId: P(a).giftId, from: a, to: b },
  { giftId: P(b).giftId, from: b, to: a },
];
// ids[i]'s gift goes to ids[i+1]
const rotateMoves = (ids) => ids.map((id, i) => ({ giftId: P(id).giftId, from: id, to: ids[(i + 1) % ids.length] }));

function exchange(kind, initiator, moves, text) {
  for (const m of moves)
    if (P(m.from)?.giftId !== m.giftId) throw new Error('Gift ownership has changed since this was set up — exchange cancelled.');
  for (const m of moves) P(m.to).giftId = m.giftId;
  S.history.push({ id: rid(), round: roundNo(), kind, initiator: initiator || null, moves, text, undone: false, t: Date.now() });
  S.overlay = null;
  toast(text);
  if (S.phase === 'round2') {
    S.r2.turnActed = true;
    if (S.r2.card) S.r2.card.acted = true;
  }
  if (S.phase === 'round3' && S.r3.current) S.r3.current.acted = true;
}

function lastUndoable() {
  for (let i = S.history.length - 1; i >= 0; i--) {
    const h = S.history[i];
    if (h.moves && !h.undone && h.kind !== 'undo') return h;
  }
  return null;
}

function undo(h, initiator) {
  exchange('undo', initiator, h.moves.map((m) => ({ giftId: m.giftId, from: m.to, to: m.from })), `⏪ Reversed: ${h.text}`);
  h.undone = true;
}

// A Protect card held by a non-initiating participant can block the exchange (Round 2 only).
async function guardedSwap(initiator, a, b, kind) {
  if (!a || !b || a === b) return ask('Choose players', 'Pick two different players.');
  if (S.phase === 'round2') {
    for (const vid of [a, b]) {
      if (vid === initiator) continue;
      const v = P(vid);
      const shield = v.kept.find((k) => k.type === 'protect');
      if (!shield) continue;
      const i = await ask(
        `🛡 ${esc(v.name)} holds “${esc(shield.title)}”`,
        `Does <b>${esc(v.name)}</b> use it to block this exchange?`,
        ['Block it! 🛡', 'Let it happen'],
      );
      if (i === 0) {
        v.kept = v.kept.filter((k) => k !== shield);
        S.r2.discard.push(shield);
        const text = `🛡 ${v.name} blocked the exchange with “${shield.title}”!`;
        S.history.push({ id: rid(), round: roundNo(), kind: 'block', initiator: vid, text, t: Date.now() });
        if (S.r2.card) S.r2.card.acted = true;
        S.overlay = null;
        toast(text);
        commit();
        return false;
      }
    }
  }
  const pa = P(a), pb = P(b);
  const ga = gl(a), gb = gl(b);
  const text =
    kind === 'steal'
      ? `🦹 ${pa.name} stole “${gb}” from ${pb.name} — ${pb.name} gets “${ga}”`
      : kind === 'force'
        ? `🎭 ${P(initiator)?.name ?? 'The GM'} forced ${pa.name} & ${pb.name} to swap: “${ga}” ⇄ “${gb}”`
        : `⇄ ${pa.name} & ${pb.name} swapped: “${ga}” ⇄ “${gb}”`;
  exchange(kind, initiator, swapMoves(a, b), text);
  commit();
  return true;
}

// Gifts taken from a player by someone else's action (for KARMA).
function stolenFrom(pid) {
  const lostVia = new Map();
  for (const h of realExchanges(S)) {
    if (h.initiator === pid) continue;
    for (const m of h.moves) if (m.from === pid) lostVia.set(m.giftId, h);
  }
  return [...lostVia.entries()]
    .map(([gid, h]) => ({ gift: G(gid), holder: S.players.find((p) => p.giftId === gid), h }))
    .filter((x) => x.gift && x.holder && x.holder.id !== pid);
}

// ---------------------------------------------------------------- phase transitions
const parseNames = () =>
  S.setupNames
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

function startR1(names) {
  S.players = names.map((name) => ({ id: rid(), name, number: null, giftId: null, kept: [] }));
  S.gifts = [];
  S.history = [];
  S.r1 = { locked: false, order: [], idx: 0 };
  S.r2 = { order: [], idx: 0, deck: [], discard: [], card: null };
  S.r3 = freshR3();
  S.phase = 'round1';
  showOverlay('announce', { title: 'Round 1 — The Acquisition', text: 'Draw a number from the bowl. Player #1 picks and unwraps first. No stealing… yet.' });
}

const R2_LAPS = 2;
// Round 2: lowest number first (#1 → #N), and the whole table goes round R2_LAPS times.
function r2Order() {
  const asc = [...S.players].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)).map((p) => p.id);
  return { order: Array.from({ length: R2_LAPS }, () => asc).flat(), laps: R2_LAPS, per: asc.length };
}

function startR2() {
  const deck = [];
  for (const d of S.cardDefs)
    for (let i = 0; i < (d.qty || 0); i++) deck.push({ type: d.type, title: d.title, text: d.text, keep: !!d.keep });
  S.r2 = {
    ...r2Order(),
    idx: 0,
    deck: shuffle(deck),
    discard: [],
    card: null,
  };
  S.phase = 'round2';
  showOverlay('announce', {
    title: 'Round 2 — The Betrayal',
    text: 'One person’s happiness is another person’s opportunity. Player #1 goes first, then up the numbers — and we go round the table twice. Draw a card and do what it says.',
  });
}

function endR2() {
  discardCurrent();
  for (const p of S.players) {
    S.r2.discard.push(...p.kept.filter((k) => !k.physical));
    p.kept = [];
  }
  S.r2.idx = S.r2.order.length;
  S.phase = 'round3';
  S.r3 = freshR3();
  showOverlay('announce', { title: 'That’s the last turn!', text: 'All cards have been collected. All protection has expired.' });
}

function drawChaos() {
  const r = S.r2;
  if (!r.deck.length) {
    r.deck = shuffle(r.discard);
    r.discard = [];
  }
  if (!r.deck.length) throw new Error('The Chaos Deck is empty. Add cards in Setup.');
  const c = { ...r.deck.pop(), uid: rid(), kept: false, acted: false };
  r.card = c;
  const t = CHAOS_TYPES[c.type] ?? { icon: '🃏', label: 'Chaos Card' };
  showOverlay('card', { variant: 'chaos', icon: t.icon, title: c.title, text: c.text, typeLabel: t.label, by: tag(P(currentPid(S))) });
}

function discardCurrent() {
  const c = S.r2.card;
  if (c && !c.kept && !c.physical) S.r2.discard.push(c);
  S.r2.card = null;
}

function setR3Player(pid) {
  S.r3.bowl = S.r3.bowl.filter((x) => x !== pid);
  S.r3.current = { playerId: pid, cardId: null, acted: false };
}

// ---------------------------------------------------------------- modal + spinner
function ask(title, html = '', buttons = ['OK']) {
  return new Promise((resolve) => {
    const m = $('#modal');
    m.innerHTML = `<div class="modal-back"><div class="modal"><h3>${title}</h3><div class="modal-body">${html}</div>
      <div class="modal-actions">${buttons.map((b, i) => `<button class="btn ${i === 0 ? 'primary' : ''}" data-i="${i}">${b}</button>`).join('')}</div></div></div>`;
    m.querySelectorAll('[data-i]').forEach((b) =>
      b.addEventListener('click', () => {
        m.innerHTML = '';
        resolve(+b.dataset.i);
      }),
    );
    m.querySelector('[data-i]')?.focus();
  });
}

function runSpin(entries, title, { broadcast = true } = {}) {
  const spin = makeSpin(entries.length);
  if (broadcast) {
    showOverlay('wheel', { entries, title, ...spin });
    commit();
  }
  return new Promise((resolve) => {
    const m = $('#spinner');
    m.innerHTML = `<div class="modal-back"><div class="modal spin-modal"><h3>${esc(title)}</h3>
      <div class="wheel-wrap"><div class="pointer"></div><canvas></canvas></div>
      <div class="wheel-result">Spinning…</div>
      <div class="modal-actions"><button class="btn primary" disabled>OK</button></div></div></div>`;
    const w = new Wheel(m.querySelector('canvas'));
    w.setEntries(entries);
    w.spin(spin).then((i) => {
      m.querySelector('.wheel-result').innerHTML = `🎯 <b>${esc(entries[i])}</b>`;
      const b = m.querySelector('button');
      b.disabled = false;
      b.focus();
      b.onclick = () => {
        m.innerHTML = '';
        resolve(i);
      };
    });
  });
}

// ---------------------------------------------------------------- render helpers
function playerSelect(id, exclude = [], placeholder = '— choose player —', selected = '') {
  return `<select id="${id}"><option value="">${placeholder}</option>${S.players
    .filter((p) => !exclude.includes(p.id))
    .map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${esc(tag(p))} — ${esc(gl(p.id))}</option>`)
    .join('')}</select>`;
}

const btn = (action, label, cls = '', extra = '') => `<button class="btn ${cls}" data-action="${action}" ${extra}>${label}</button>`;

const scriptBox = (key, showBtn = true) =>
  `<div class="script"><div class="script-label">🎙 GM 1 says</div><p>“${esc(SCRIPT[key].text)}”</p>${showBtn ? btn('say', '🖥 Show on display', 'small', `data-key="${key}"`) : ''}</div>`;

function cardFace(c, variant = 'chaos') {
  const t = variant === 'heist' ? { icon: c.icon, label: 'Heist Card' } : (CHAOS_TYPES[c.type] ?? { icon: '🃏', label: 'Printed card' });
  return `<div class="cardface ${variant}"><div class="cf-type">${esc(t.label)}</div><div class="cf-icon">${t.icon}</div>
    <div class="cf-title">${esc(c.title)}</div><div class="cf-text">${esc(c.text)}</div></div>`;
}

// ---------------------------------------------------------------- render
function render() {
  $('#stepper').innerHTML = PHASES.map((ph, i) => {
    const cur = PHASES.findIndex((x) => x.id === S.phase);
    const cls = ph.id === S.phase ? 'active' : i < cur ? 'done' : '';
    return `<button class="step ${cls}" data-action="goto-phase" data-phase="${ph.id}">${ph.label}</button>`;
  }).join('');
  $('[data-action="view-tools"]').classList.toggle('active', ui.view === 'tools');
  $('#main').innerHTML = ui.view === 'tools' ? toolsHTML() : { setup: setupHTML, round1: r1HTML, round2: r2HTML, round3: r3HTML, final: finalHTML }[S.phase]();
  $('#side').innerHTML = sideHTML();
  const gi = $('#gift-label');
  if (gi) gi.focus();
}

function setupHTML() {
  const names = parseNames();
  return `
  <h2>Setup</h2>
  <div class="grid2">
    <div class="card">
      <h3>Players <span class="muted">— one per line, in <b>clockwise</b> seating order</span></h3>
      <textarea id="names" rows="13" placeholder="Alex&#10;Bella&#10;Chen&#10;…">${esc(S.setupNames)}</textarea>
      <div class="row between"><span id="name-count" class="muted">${countText(names.length)}</span>${btn('sample-names', 'Fill sample names', 'small ghost')}</div>
      <p class="muted small">Seating order matters for “pass left / right” cards. Left = the next person clockwise.</p>
    </div>
    <div class="card">
      <h3>Opening</h3>
      ${scriptBox('opening')}
      <h3 style="margin-top:16px">Host duties</h3>
      <ul class="tight">
        <li><b>GM 1</b> — explain rules, announce turns, deliver the surprise finale.</li>
        <li><b>GM 2</b> — run this console: decks, numbers, exchanges, card conflicts.</li>
      </ul>
      <h3 style="margin-top:16px">House rules</h3>
      <ul class="tight small">${HOUSE_RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    </div>
  </div>

  <div class="card">
    <div class="row between"><h3>Round 2 cards</h3>
      <label class="switch"><input type="checkbox" id="use-app-deck" ${useAppDeck() ? 'checked' : ''}><span></span> Use the app’s Chaos Deck</label></div>
    ${
      useAppDeck()
        ? '<p class="small">✅ <b>App deck ON</b> — the console draws a random card each turn and flips it on the display.</p>'
        : '<p class="small">🃏 <b>Printed cards</b> — players draw and read your real cards. Each turn the console just shows a swap tool and <b>Done — next player</b>.</p>'
    }
  </div>

  <div class="card ${useAppDeck() ? '' : 'dimmed'}">
    <div class="row between"><h3>App Chaos Deck ${useAppDeck() ? '' : '<span class="muted small">(off — not used in Round 2)</span>'}</h3><div id="deck-summary">${deckSummaryHTML()}</div></div>
    <p class="muted small">Placeholder wording — once the commercial deck arrives, edit these rows to match the printed cards.
      Remove cards that need unopened gifts, permanent immunity, extra gifts, or that end the game early. “Keep” = card stays face up with the player until used.</p>
    <table class="deck">
      <thead><tr><th>Type</th><th>Title</th><th>Card text</th><th>Qty</th><th>Keep</th><th></th></tr></thead>
      <tbody>${S.cardDefs
        .map(
          (d) => `<tr>
        <td><select data-card-id="${d.id}" data-field="type">${Object.entries(CHAOS_TYPES)
          .map(([k, t]) => `<option value="${k}" ${k === d.type ? 'selected' : ''}>${t.icon} ${t.label}</option>`)
          .join('')}</select></td>
        <td><input data-card-id="${d.id}" data-field="title" value="${esc(d.title)}"></td>
        <td><input data-card-id="${d.id}" data-field="text" value="${esc(d.text)}"></td>
        <td><input data-card-id="${d.id}" data-field="qty" type="number" min="0" max="20" value="${d.qty}" class="qty"></td>
        <td class="center"><input data-card-id="${d.id}" data-field="keep" type="checkbox" ${d.keep ? 'checked' : ''}></td>
        <td>${btn('del-card', '✕', 'small ghost', `data-id="${d.id}" title="Remove"`)}</td></tr>`,
        )
        .join('')}</tbody>
    </table>
    <div class="row">${btn('add-card', '+ Add card', 'small')} ${btn('reset-deck', 'Reset to suggested mix', 'small ghost')}</div>
  </div>

  <div class="card secret">
    <div class="row between"><h3>🤫 Round 3 · Heist Deck <span class="muted">— secret, never shown on the display until the finale</span></h3>
      <span id="heist-summary" class="hd-summary">${heistSummary()}</span></div>
    <p class="muted small">Switch a card <b>on</b> to shuffle it into the random draw. Cards that are off stay in your back pocket — in Round 3 you can still <b>🎯 pick any card on the spot</b>. Click any title or text to edit it.</p>
    ${heistGroup('🃏 In the deck', 'drawn at random', S.heistDefs.filter((c) => c.inDeck))}
    ${heistGroup('🎯 Extras', 'off the deck — pick on the spot', S.heistDefs.filter((c) => !c.inDeck))}
    <div class="row">${btn('add-heist', '+ Add Heist card', 'small')} ${btn('reset-heist', 'Reset all cards to default', 'small ghost')}</div>
  </div>

  <div class="row end">${btn('start-r1', 'Start Round 1 →', 'primary big')}</div>`;
}

function heistGroup(title, sub, cards) {
  return `<div class="hd-group"><div class="hd-head">${title} <span class="hd-count">${cards.length}</span> <span class="muted small">${sub}</span></div>
    ${cards.length ? `<div class="hd-grid">${cards.map(heistTile).join('')}</div>` : '<p class="muted small hd-empty">No cards here.</p>'}</div>`;
}

function heistTile(c) {
  return `<div class="hcard ${c.inDeck ? 'on' : ''}">
    <div class="hc-top">
      <input class="hc-icon" data-heist-id="${c.id}" data-field="icon" value="${esc(c.icon)}" title="Icon (emoji)">
      <textarea class="hc-title" data-heist-id="${c.id}" data-field="title" rows="1" title="Card title">${esc(c.title)}</textarea>
      ${btn('del-heist', '✕', 'hc-del', `data-id="${c.id}" title="Delete this card"`)}
    </div>
    <textarea class="hc-text" data-heist-id="${c.id}" data-field="text" rows="3" placeholder="What the card says…">${esc(c.text)}</textarea>
    <div class="hc-foot">
      <label class="hc-act" title="What the console does when this card is played">⚙️
        <select data-heist-id="${c.id}" data-field="action">${Object.entries(HEIST_ACTIONS)
          .map(([k, l]) => `<option value="${k}" ${k === c.action ? 'selected' : ''}>${esc(l)}</option>`)
          .join('')}</select></label>
      <label class="switch hc-switch" title="Shuffle into the random draw"><input type="checkbox" data-heist-id="${c.id}" data-field="inDeck" ${c.inDeck ? 'checked' : ''}><span></span>${c.inDeck ? 'In deck' : 'Off'}</label>
    </div>
  </div>`;
}

function heistSummary() {
  const n = S.heistDefs.filter((c) => c.inDeck).length;
  return `${n} card${n === 1 ? '' : 's'} in the deck · up to ${S.r3?.maxDraws ?? R3_DRAWS} draws`;
}

const countText = (n) => `${n} player${n === 1 ? '' : 's'}${n && (n < 10 || n > 12) ? ' · designed for 10–12' : ''}`;

function deckSummaryHTML() {
  const counts = {};
  let total = 0;
  for (const d of S.cardDefs) {
    counts[d.type] = (counts[d.type] || 0) + (d.qty || 0);
    total += d.qty || 0;
  }
  const chips = Object.entries(CHAOS_TYPES)
    .map(([k, t]) => {
      const n = counts[k] || 0;
      return `<span class="chip ${n === t.target ? 'ok' : 'warn'}" title="${esc(t.label)} — suggested ${t.target}">${t.icon} ${n}/${t.target}</span>`;
    })
    .join('');
  return `${chips} <b class="${total === 20 ? 'ok-text' : 'warn-text'}">${total} cards</b> <span class="muted small">(~20 suggested)</span>`;
}

function r1HTML() {
  const r = S.r1;
  const n = S.players.length;
  if (!r.locked) {
    return `<h2>Round 1 — The Acquisition <span class="muted">· draw numbers</span></h2>
    <div class="card">
      <p>Each player draws a numbered slip (1–${n}) from the bowl. Type the numbers in, or let the console draw them.</p>
      <table class="nums"><tbody>${S.players
        .map((p) => `<tr><td>${esc(p.name)}</td><td><input type="number" min="1" max="${n}" data-num-id="${p.id}" value="${p.number ?? ''}"></td></tr>`)
        .join('')}</tbody></table>
      <div class="row">${btn('r1-random', '🎲 Digital draw (random numbers)', '')} ${btn('r1-lock', 'Lock numbers & begin →', 'primary')}</div>
    </div>`;
  }
  if (r.idx < r.order.length) {
    const p = P(r.order[r.idx]);
    return `<h2>Round 1 — The Acquisition</h2>
    <div class="card turn">
      <div class="turn-k">Turn ${r.idx + 1} of ${r.order.length}</div>
      <div class="turn-name"><span class="num">#${p.number}</span> ${esc(p.name)}</div>
      <p>Select and unwrap one gift from the centre, then show it to the group.</p>
      <label class="lbl">What did they unwrap?</label>
      <div class="row"><input id="gift-label" placeholder="e.g. Scented candle" autocomplete="off">${btn('r1-unwrap', '🎁 Unwrapped!', 'primary')}</div>
      <div class="row">${r.idx > 0 ? btn('r1-back', '← Undo previous unwrap', 'small ghost') : btn('r1-unlock', '← Change numbers', 'small ghost')}</div>
    </div>
    <p class="muted small">No stealing or swapping yet. Tip: click a player or gift name in the board to fix it later.</p>`;
  }
  return `<h2>Round 1 — The Acquisition</h2>
    <div class="card">
      <p>✅ Everyone has exactly one opened gift. Give everyone a moment to admire them.</p>
      ${scriptBox('r1end')}
      <div class="row">${btn('r1-back', '← Undo last unwrap', 'small ghost')}</div>
    </div>
    <div class="row end">${btn('start-r2', 'Start Round 2 — The Betrayal →', 'primary big')}</div>`;
}

function r2HTML() {
  const r = S.r2;
  const n = r.order.length;
  if (r.idx >= n) {
    return `<h2>Round 2 — The Betrayal</h2>
    <div class="card"><p>✅ Both laps done — everyone has had ${r.laps ?? 1} turn${(r.laps ?? 1) === 1 ? '' : 's'}.</p>
      <p>Next: collect all remaining cards — all protection expires. Then <b>pretend the game is over</b>…</p>
      <div class="row">${btn('r2-reopen', '← Back to last turn', 'small ghost')}</div></div>
    <div class="row end">${btn('r2-end', 'Collect cards & end Round 2 →', 'primary big')}</div>`;
  }
  const cur = P(r.order[r.idx]);
  const c = r.card;
  let body;
  if (!useAppDeck()) {
    const acted = r.turnActed;
    body = `${acted ? '<div class="acted">✓ Swap recorded — swap again if the card says so, or move on.</div>' : ''}
      <label class="lbl">${esc(cur.name)} swaps gifts with…</label>
      <div class="row">${playerSelect('t-swap', [cur.id])}${btn('r2-swap', '⇄ Swap', 'primary big')}</div>
      <details class="more"><summary>More tools — two others swap, pass left/right, rotate, shield, undo</summary>
        <div class="grid2">
          <div><label class="lbl">Two other players swap</label>
            <div class="col">${playerSelect('any-a', [], '— player A —')}${playerSelect('any-b', [], '— player B —')}</div>${btn('any-swap', '⇄ Swap them', 'small')}</div>
          <div><label class="lbl">Rotate three gifts (1st → 2nd → 3rd → 1st)</label>
            <div class="col">${playerSelect('rot-a')}${playerSelect('rot-b')}${playerSelect('rot-c')}</div>${btn('any-rotate', '🔄 Rotate', 'small')}</div>
        </div>
        <div class="row">${btn('r2-pass', '⬅ Everyone pass LEFT', 'small', 'data-dir="left"')} ${btn('r2-pass', 'Everyone pass RIGHT ➡', 'small', 'data-dir="right"')}
          ${btn('r2-shield', `🛡 ${esc(cur.name)} keeps a shield card`, 'small')} ${btn('undo-last', '⏪ Undo last', 'small ghost')}</div>
      </details>
      <div class="row between turn-foot">${r.idx > 0 ? btn('r2-prev', '← Previous player', 'small ghost') : '<span></span>'}
        ${btn('r2-next', 'Done — next player →', acted ? 'primary big' : 'big')}</div>`;
  } else if (!c) {
    body = `<div class="center pad">${btn('r2-draw', '🃏 Draw Chaos Card', 'primary huge')}</div>
      <p class="muted small center">${cur.name} draws one card and reads it aloud. ${r.deck.length} cards left in the deck.</p>`;
  } else {
    body = `<div class="card-row">${cardFace(c)}<div class="card-actions">${chaosActions(c, cur)}</div></div>
      ${moreTools(cur.id, c.type === 'other')}
      <div class="row between turn-foot">
        ${btn('r2-replace', '↻ Can’t execute — draw replacement', 'ghost')}
        ${btn('r2-next', c.acted || c.kept ? '✔ Done — next player →' : 'Skip / done — next player →', c.acted || c.kept ? 'primary' : '')}
      </div>`;
  }
  return `<h2>Round 2 — The Betrayal</h2>
  <div class="card turn">
    <div class="row between"><div class="turn-k">${(() => { const t = r2Turn(r); return `Lap ${t.lap} of ${t.laps} · player ${t.k} of ${t.per}`; })()} <span class="muted">(turn ${r.idx + 1} of ${n})</span></div>
      <div class="muted small">${useAppDeck() ? `Deck ${r.deck.length} · Discard ${r.discard.length}` : '🃏 Printed cards'}</div></div>
    <div class="turn-name"><span class="num">#${cur.number}</span> ${esc(cur.name)} <span class="muted small">holds “${esc(gl(cur.id))}”</span></div>
    ${body}
  </div>
  <div class="row">${useAppDeck() && r.idx > 0 && !c ? btn('r2-prev', '← Previous player', 'small ghost') : ''}</div>`;
}

function chaosActions(c, cur) {
  const done = c.acted ? '<div class="acted">✓ Action recorded</div>' : '';
  switch (c.type) {
    case 'steal':
    case 'conditional':
      return `${done}<label class="lbl">${esc(cur.name)} exchanges with…</label>
        <div class="row">${playerSelect('t-steal', [cur.id])}${btn('r2-steal', c.type === 'steal' ? '🦹 Steal' : '⇄ Swap', 'primary')}</div>
        ${c.type === 'conditional' ? '<p class="muted small">If the condition can’t be met, nothing happens (or draw a replacement).</p>' : ''}`;
    case 'challenge':
      return `${done}<div class="row">${btn('coin', '🪙 Flip coin')} ${btn('dice', '🎲 Roll dice')} ${btn('rps', '✊ RPS duel screen')}</div>
        <label class="lbl">If ${esc(cur.name)} wins — exchange with…</label>
        <div class="row">${playerSelect('t-steal', [cur.id])}${btn('r2-steal', '⇄ Swap', 'primary')}</div>`;
    case 'force':
      return `${done}<label class="lbl">${esc(cur.name)} forces these two to swap:</label>
        <div class="col">${playerSelect('t-force-a', [cur.id])}${playerSelect('t-force-b', [cur.id])}</div>
        <div class="row">${btn('r2-force', '🎭 Force swap', 'primary')}</div>`;
    case 'pass': {
      const hint = /right/i.test(c.text + c.title) ? 'right' : /left/i.test(c.text + c.title) ? 'left' : '';
      return `${done}<p>Everyone passes their gift one seat (seating order from Setup).</p>
        <div class="row">${btn('r2-pass', '⬅ Pass LEFT (clockwise)', hint === 'left' ? 'primary' : '', 'data-dir="left"')}
        ${btn('r2-pass', 'Pass RIGHT ➡', hint === 'right' ? 'primary' : '', 'data-dir="right"')}</div>`;
    }
    case 'protect':
      return c.kept
        ? `<div class="acted">🛡 Kept face up by ${esc(cur.name)} — the console will offer it when someone targets them.</div>`
        : `<p>Defensive card — ${esc(cur.name)} keeps it face up until used.</p>${btn('r2-keep', '🛡 Keep face up', 'primary')}`;
    case 'reverse': {
      const h = lastUndoable();
      return `${done}${h ? `<p>Most recent exchange:<br><b>${esc(h.text)}</b></p>${btn('undo-last', '⏪ Reverse it', 'primary')}` : '<p class="muted">No exchanges to reverse yet — draw a replacement.</p>'}
        ${!c.kept ? `<p class="muted small">If your printed card is reactive (“use any time”), keep it instead:</p>${btn('r2-keep', 'Keep face up', 'small')}` : ''}`;
    }
    default:
      return `${done}<p>Use the exchange tools below to record what the card did${c.type === 'other' ? '' : ''}.</p>
        ${!c.kept ? btn('r2-keep', 'Player keeps this card face up', 'small') : ''}`;
  }
}

function moreTools(curId, open = false) {
  return `<details class="more" ${open ? 'open' : ''}><summary>More exchange tools (for unusual cards / GM rulings)</summary>
    <div class="grid2">
      <div><label class="lbl">Swap any two players</label>
        <div class="col">${playerSelect('any-a')}${playerSelect('any-b')}</div>${btn('any-swap', '⇄ Swap', 'small')}</div>
      <div><label class="lbl">Rotate three gifts (1st → 2nd → 3rd → 1st)</label>
        <div class="col">${playerSelect('rot-a')}${playerSelect('rot-b')}${playerSelect('rot-c')}</div>${btn('any-rotate', '🔄 Rotate', 'small')}</div>
    </div>
    <div class="row">${btn('undo-last', '⏪ Undo last exchange', 'small ghost')} ${btn('coin', '🪙 Coin', 'small ghost')} ${btn('dice', '🎲 Dice', 'small ghost')}
      ${S.r2.card && !S.r2.card.kept ? btn('r2-keep', 'Keep this card face up', 'small ghost') : ''}</div>
  </details>`;
}

function r3HTML() {
  const r = S.r3;
  if (r.step === 'photo') {
    return `<h2>Round 3 — The Final Heartbreak <span class="muted">· secret</span></h2>
    <div class="card">
      <ol class="steps">
        <li><b>Pretend the game has ended.</b> Ask everyone to hold up their gifts for a group photo.
          <div class="row">${btn('r3-photo', '📸 Show “group photo” screen')}</div></li>
        <li><b>Then reveal the Heist Deck.</b>${scriptBox('heist', false)}
          <div class="row">${btn('r3-reveal', '😈 Reveal the Heist', 'primary big')}</div></li>
      </ol>
    </div>`;
  }
  const drawsList = r.draws.length
    ? `<ol class="draws">${r.draws.map((d) => `<li>${esc(tag(P(d.playerId)))} → <b>${esc(heistDef(d.cardId)?.icon)} ${esc(heistDef(d.cardId)?.title)}</b></li>`).join('')}</ol>`
    : '';
  if (r.ended) {
    return `<h2>Round 3 — The Final Heartbreak</h2>
    <div class="card">${r.miracle ? '<p>🌟 <b>Christmas Miracle!</b> The game ends immediately.</p>' : `<p>${r.draws.length} Heist Card${r.draws.length === 1 ? ' has' : 's have'} been played.</p>`}${drawsList}</div>
    <div class="row between">${!r.miracle && r.bowl.length ? btn('r3-more', '😈 One more draw…', 'ghost') : '<span></span>'}${btn('r3-final', '🎄 Declare final ownership →', 'primary big')}</div>`;
  }
  const cur = r.current;
  let body;
  if (!cur) {
    const left = r.maxDraws - r.draws.length;
    body = `<p>Player numbers are back in the bowl. Draw a number (${left} draw${left === 1 ? '' : 's'} left).</p>
      <div class="center pad">${btn('r3-spin', '🎡 Spin the bowl', 'primary huge')}</div>
      <details class="more"><summary>Using the physical bowl instead?</summary>
        <div class="row">${playerSelect('r3-pick', S.players.filter((p) => !r.bowl.includes(p.id)).map((p) => p.id), '— number drawn —')}${btn('r3-manual', 'Set player', 'small')}</div></details>`;
  } else {
    const p = P(cur.playerId);
    if (!cur.cardId) {
      const used = new Set(r.draws.map((d) => d.cardId));
            body = `<div class="turn-name"><span class="num heist">#${p.number}</span> ${esc(p.name)} <span class="muted small">holds “${esc(gl(p.id))}”</span></div>
        <div class="row center-row pad">
          ${btn('r3-draw', `🃏 Draw random card <span class="muted small">(${r.deck.length ? `${r.deck.length} left` : 'deck reshuffles'})</span>`, 'primary huge', r.deck.length || S.heistDefs.some((c) => c.inDeck) ? '' : 'disabled')}
        </div>
        <details class="more"><summary>🎯 GM picks the card on the spot</summary>
          <div class="pick-grid">${S.heistDefs
            .map(
              (c) => `<button class="btn pick" data-action="r3-choose" data-id="${c.id}">${c.icon} <b>${esc(c.title)}</b>
                ${used.has(c.id) ? '<span class="chip warn">played</span>' : r.deck.includes(c.id) ? '' : '<span class="chip">extra</span>'}
                <span class="muted small">${esc(c.text)}</span></button>`,
            )
            .join('')}</div></details>`;
    } else {
      const c = heistDef(cur.cardId);
      body = `<div class="turn-name"><span class="num heist">#${p.number}</span> ${esc(p.name)} <span class="muted small">holds “${esc(gl(p.id))}”</span></div>
        <div class="card-row">${cardFace(c, 'heist')}<div class="card-actions">${heistActions(c, p)}</div></div>
        ${c.action !== 'miracle' ? moreTools(p.id) : ''}
        <div class="row between turn-foot">${!cur.acted ? btn('r3-undraw', '↩ Put card back / choose again', 'ghost') : '<span></span>'}${
          c.action === 'miracle'
            ? ''
            : btn('r3-next', r.draws.length + 1 >= r.maxDraws ? 'Done — that was the last draw →' : '✔ Done — draw next number →', cur.acted ? 'primary' : '')
        }</div>`;
    }
  }
  return `<h2>Round 3 — The Final Heartbreak</h2>
  <div class="card turn"><div class="row between"><div class="turn-k">Heist draw ${r.draws.length + 1} of ${r.maxDraws} · no defence or immunity applies</div>
    <div class="row tight-row"><span class="muted small">Draws this finale</span>${btn('r3-draws', '−', 'small ghost', 'data-d="-1"')}<b>${r.maxDraws}</b>${btn('r3-draws', '+', 'small ghost', 'data-d="1"')}</div></div>${body}</div>
  ${drawsList ? `<div class="card"><h3>Played so far</h3>${drawsList}</div>` : ''}`;
}

function heistActions(c, p) {
  const done = S.r3.current.acted ? '<div class="acted">✓ Action recorded</div>' : '';
  switch (c.action) {
    case 'override':
      return `${done}<label class="lbl">${esc(p.name)} exchanges with… (no protection)</label>
        <div class="row">${playerSelect('t-over', [p.id])}${btn('r3-override', `${c.icon} Exchange`, 'primary')}</div>`;
    case 'karma': {
      const list = stolenFrom(p.id);
      if (!list.length) return `${done}<p>Nothing was ever stolen from ${esc(p.name)} (by tracked exchanges). <b>Nothing happens.</b></p>`;
      return `${done}<p>Gifts taken from ${esc(p.name)} by others — GM picks the one they reclaim:</p>
        <div class="col">${list
          .map(
            (x) =>
              `<button class="btn karma" data-action="r3-karma" data-gift="${x.gift.id}">Reclaim “${esc(x.gift.label)}” from ${esc(x.holder.name)}
               <span class="muted small">— lost in R${x.h.round}: ${esc(x.h.text)}</span></button>`,
          )
          .join('')}</div>`;
    }
    case 'collateral':
      return `${done}<label class="lbl">Choose two other players</label>
        <div class="col">${playerSelect('col-a', [p.id], '— player A —')}${playerSelect('col-b', [p.id], '— player B —')}</div>
        <div class="row">${btn('r3-collateral', `${c.icon} ${esc(p.name)} → A → B → ${esc(p.name)}`, 'primary', 'data-dir="fwd"')}
          ${btn('r3-collateral', `${c.icon} ${esc(p.name)} → B → A → ${esc(p.name)}`, 'primary', 'data-dir="rev"')}</div>
        <p class="muted small">“X → Y” means X’s gift goes to Y.</p>`;
    case 'force':
      return `${done}<label class="lbl">These two players must swap:</label>
        <div class="col">${playerSelect('t-force-a', [p.id])}${playerSelect('t-force-b', [p.id])}</div>
        <div class="row">${btn('r2-force', `${c.icon} Force swap`, 'primary')}</div>`;
    case 'pass':
      return `${done}<p>Everyone passes their gift one seat.</p>
        <div class="row">${btn('r2-pass', '⬅ Pass LEFT (clockwise)', '', 'data-dir="left"')} ${btn('r2-pass', 'Pass RIGHT ➡', '', 'data-dir="right"')}</div>`;
    case 'judge': {
      const cur = S.r3.current;
      const judge = cur.judge ? P(cur.judge) : null;
      if (cur.acted && judge) return `${done}<p>⚖️ Judge <b>${esc(judge.name)}</b> has ruled.</p>`;
      if (!judge)
        return `<label class="lbl">${esc(p.name)} chooses the Judge</label>
          <div class="row">${playerSelect('t-judge', [p.id], '— choose the Judge —')}${btn('r3-judge-set', '⚖️ Appoint Judge', 'primary')}</div>
          <div class="row">${btn('r3-judge-spin', '🎡 Or spin for a random Judge', 'small')}</div>`;
      return `<p>⚖️ <b>Judge ${esc(judge.name)}</b> decides who ${esc(p.name)} must swap with.</p>
        <label class="lbl">The Judge’s verdict: ${esc(p.name)} swaps with…</label>
        <div class="row">${playerSelect('t-verdict', [p.id])}${btn('r3-judge-swap', '🔨 Swap!', 'primary')}</div>
        <div class="row">${btn('r3-judge-reset', '↻ Choose a different Judge', 'small ghost')}</div>
        <p class="muted small">The Judge may even choose themselves.</p>`;
    }
    case 'mostrobbed':
    case 'topthief':
    case 'hottest':
    case 'homesick': {
      const a = autoTarget(c.action, p.id);
      if (S.r3.current.acted) return done;
      if (a.none) return `<p>${esc(a.none)}</p>`;
      return `<p>🎯 Target: ${a.ids.map((id) => `<b>${esc(tag(P(id)))}</b>`).join(' or ')} <span class="muted small">— ${esc(a.why)}${a.ids.length > 1 ? ' (tie — the GM picks)' : ''}</span></p>
        <div class="row"><select id="t-auto">${a.ids.map((id) => `<option value="${id}">${esc(tag(P(id)))} — ${esc(gl(id))}</option>`).join('')}</select>
          ${btn('r3-auto-swap', `${c.icon} Swap!`, 'primary')}</div>`;
    }
    case 'roulette':
      return S.r3.current.acted ? done : `<p>The wheel decides who ${esc(p.name)} swaps with.</p>${btn('r3-roulette', '🎰 Spin the wheel', 'primary big')}`;
    case 'snowglobe':
      return S.r3.current.acted
        ? done
        : `<p>All ${S.players.length} gifts get shuffled. Nobody keeps what they have.</p>${btn('r3-snowglobe', '❄️ Shake the snow globe', 'primary big')}`;
    case 'rewind': {
      if (S.r3.current.acted) return done;
      const list = [];
      for (let i = S.history.length - 1; i >= 0 && list.length < 3; i--) {
        const h = S.history[i];
        if (h.moves && !h.undone && h.kind !== 'undo') list.push(h);
      }
      if (!list.length) return '<p>No exchanges to undo — nothing happens.</p>';
      return `<p>These ${list.length} exchange${list.length === 1 ? '' : 's'} will be reversed, newest first:</p>
        <ol class="draws">${list.map((h) => `<li>${esc(h.text)}</li>`).join('')}</ol>
        <div class="row">${btn('r3-rewind', '⏳ Turn back time', 'primary big')}</div>`;
    }
    case 'group': {
      const g = S.r3.current.group ?? { picked: [] };
      const who = c.who || 'this card applies to';
      if (S.r3.current.acted) return `${done}<p>Shuffled between ${g.picked.map((id) => esc(P(id).name)).join(', ')}.</p>`;
      const k = g.picked.length;
      return `<label class="lbl">Tick everyone ${esc(who)} (${k} selected)</label>
        <div class="pick-players">${S.players
          .map((q) => `<label class="pp ${g.picked.includes(q.id) ? 'on' : ''}"><input type="checkbox" data-group-pick="${q.id}" ${g.picked.includes(q.id) ? 'checked' : ''}> ${esc(tag(q))}</label>`)
          .join('')}</div>
        <div class="row">${btn('r3-group-show', '📣 Show them on screen', '', k ? '' : 'disabled')} ${btn('r3-group-shuffle', `🔀 Shuffle their ${k} gifts`, 'primary', k >= 2 ? '' : 'disabled')}</div>
        <p class="muted small">${k === 1 ? 'Only one person — they can’t swap alone, so <b>nothing happens</b>.' : 'Nobody in the group keeps their own gift.'}</p>`;
    }
    case 'dice': {
      const d = S.r3.current.dice;
      if (S.r3.current.acted && d) return `${done}<p>🎲 Rolled <b>${d.roll}</b> — gifts shuffled between ${d.picked.map((id) => esc(P(id).name)).join(', ')}.</p>`;
      if (!d)
        return `<p>${esc(p.name)} rolls the die…</p>
          <div class="row">${btn('r3-dice-roll', '🎲 Roll the die', 'primary big')}</div>
          <label class="lbl">Rolled a real die? Tap the result</label>
          <div class="row">${[1, 2, 3, 4, 5, 6].map((n) => btn('r3-dice-set', String(n), 'small', `data-n="${n}"`)).join(' ')}</div>`;
      if (d.roll < 2)
        return `<p>🎲 Rolled <b>${d.roll}</b> — one player can’t swap with themselves. <b>Lucky escape, nothing happens!</b></p>${btn('r3-dice-reset', '↻ Re-roll', 'small ghost')}`;
      const k = d.picked.length;
      return `<p>🎲 Rolled <b>${d.roll}</b> → ${d.roll} players shuffle their gifts.</p>
        <div class="row">${btn('r3-dice-pick', `🎰 Pick ${d.roll} at random`, 'primary')} ${btn('r3-dice-reset', '↻ Re-roll', 'small ghost')}</div>
        <label class="lbl">Selected players (${k} / ${d.roll}) — tick to change</label>
        <div class="pick-players">${S.players
          .map((q) => `<label class="pp ${d.picked.includes(q.id) ? 'on' : ''}"><input type="checkbox" data-dice-pick="${q.id}" ${d.picked.includes(q.id) ? 'checked' : ''}> ${esc(tag(q))}</label>`)
          .join('')}</div>
        <div class="row">${btn('r3-dice-shuffle', `🔀 Shuffle these ${k} gifts`, 'primary', k >= 2 ? '' : 'disabled')}</div>
        <p class="muted small">Nobody keeps their own gift. Anyone can be picked — including ${esc(p.name)}.${k && k !== d.roll ? ` <b>Note: ${k} selected, die says ${d.roll}.</b>` : ''}</p>`;
    }
    case 'miracle':
      return `<p>Nothing happens. Everyone keeps their current gift.</p>${btn('r3-miracle', `${c.icon} End the game now`, 'primary big')}`;
    default:
      return `${done}<p>Resolve this card with the exchange tools below.</p>
        <label class="lbl">Quick swap: ${esc(p.name)} exchanges with…</label>
        <div class="row">${playerSelect('t-over', [p.id])}${btn('r3-override', '⇄ Swap', 'primary')}</div>`;
  }
}

function finalHTML() {
  const st = stats(S);
  return `<h2>🎄 Final Ownership</h2>
  <div class="card">
    <p>Declared final — no further exchanges. Take the group photo! 📸</p>
    <table class="final"><thead><tr><th>#</th><th>Player</th><th>Takes home</th></tr></thead><tbody>${S.players
      .map((p) => `<tr><td>${p.number ?? ''}</td><td>${esc(p.name)}</td><td><b>${esc(gl(p.id))}</b></td></tr>`)
      .join('')}</tbody></table>
  </div>
  <div class="card"><h3>Heist stats</h3><ul class="tight">
    <li>${st.exchanges} exchanges in total</li>
    ${st.topGift ? `<li>Most-wanted gift: <b>${esc(st.topGift.gift?.label)}</b> (moved ${st.topGift.n}×)</li>` : ''}
    ${st.topVictim ? `<li>Most betrayed: <b>${esc(st.topVictim.player?.name)}</b> (lost a gift ${st.topVictim.n}×)</li>` : ''}
    <li>${st.homeAgain.length} player(s) ended up with the gift they unwrapped${st.homeAgain.length ? `: ${st.homeAgain.map((p) => esc(p.name)).join(', ')}` : ''}</li>
  </ul></div>
  <div class="row">${btn('clear-overlay', '🖥 Show final board on display')} ${btn('reset', 'New game…', 'ghost')}</div>`;
}

function toolsHTML() {
  if (!ui.wheelText && S.players.length) ui.wheelText = S.players.map(tag).join('\n');
  return `<div class="row between"><h2>🧰 GM Tools</h2>${btn('view-game', '← Back to game', 'ghost')}</div>
  <div class="grid2">
    <div class="card">
      <h3>🎡 Spin wheel</h3>
      <label class="lbl">Title</label><input id="wheel-title" value="${esc(ui.wheelTitle)}">
      <label class="lbl">Entries (one per line)</label>
      <textarea id="wheel-text" rows="10">${esc(ui.wheelText)}</textarea>
      <div class="row">
        ${btn('tool-wheel-players', 'Use player names', 'small ghost')}
        ${btn('tool-wheel-yesno', 'Yes / No', 'small ghost')}
        <label class="check"><input type="checkbox" id="wheel-display" checked> Show on display</label>
      </div>
      <div class="row">${btn('tool-spin', '🎡 Spin!', 'primary big')}</div>
    </div>
    <div>
      <div class="card"><h3>⇄ Swap &amp; rotate gifts</h3>
        <label class="lbl">Swap any two players</label>
        <div class="col">${playerSelect('any-a')}${playerSelect('any-b')}</div>${btn('any-swap', '⇄ Swap', 'small primary')}
        <label class="lbl">Rotate three gifts (1st → 2nd → 3rd → 1st)</label>
        <div class="col">${playerSelect('rot-a')}${playerSelect('rot-b')}${playerSelect('rot-c')}</div>${btn('any-rotate', '🔄 Rotate', 'small primary')}
        <div class="row">${btn('r2-pass', '⬅ Everyone pass LEFT', 'small', 'data-dir="left"')} ${btn('r2-pass', 'Everyone pass RIGHT ➡', 'small', 'data-dir="right"')} ${btn('undo-last', '⏪ Undo last', 'small ghost')}</div>
      </div>
      <div class="card"><h3>🎲 Chance</h3>
        <div class="row">${btn('coin', '🪙 Flip a coin')} ${btn('dice', '🎲 Roll a die')} ${btn('rps', '✊✋✌️ RPS duel screen')}</div>
        <p class="muted small">Results animate on the display too.</p></div>
      <div class="card"><h3>📣 Announcement</h3>
        <label class="lbl">Title</label><input id="ann-title" value="${esc(ui.annTitle)}" placeholder="e.g. 5-minute break!">
        <label class="lbl">Message</label><textarea id="ann-text" rows="3">${esc(ui.annText)}</textarea>
        <div class="row">${btn('tool-announce', 'Show on display', 'primary')} ${btn('clear-overlay', 'Clear display', 'ghost')}</div>
        <label class="lbl">Script lines</label>
        <div class="row">${btn('say', 'Opening line', 'small ghost', 'data-key="opening"')} ${btn('say', 'End of Round 1', 'small ghost', 'data-key="r1end"')}</div>
      </div>
    </div>
  </div>`;
}

function sideHTML() {
  const cur = currentPid(S);
  const ov = S.overlay;
  const status = `<div class="card status"><div>🖥 Display: <b>${ov ? esc(ov.kind === 'announce' ? `“${ov.title}”` : ov.kind) : 'game board'}</b></div>
    ${ov ? btn('clear-overlay', 'Clear', 'small ghost') : ''}</div>`;
  if (!S.players.length) {
    const names = parseNames();
    return `${status}<div class="card"><h3>Players</h3>${names.length ? `<ol class="tight">${names.map((n) => `<li>${esc(n)}</li>`).join('')}</ol>` : '<p class="muted">Add names in Setup.</p>'}</div>`;
  }
  const rows = S.players
    .map(
      (p, i) => `<tr class="${p.id === cur ? 'is-cur' : ''}">
      <td class="muted">${i + 1}</td><td><b>${p.number ?? '–'}</b></td><td><a href="#" class="pname" data-action="rename-player" data-pid="${p.id}" title="Click to fix the name">${esc(p.name)}</a></td>
      <td>${p.giftId ? `<a href="#" data-action="rename-gift" data-gift="${p.giftId}" title="Click to rename">${esc(gl(p.id))}</a>` : '<span class="muted">—</span>'}
      ${p.kept.map((k) => `<button class="chip" data-action="use-kept" data-pid="${p.id}" data-uid="${k.uid}" title="Use / discard this card">${CHAOS_TYPES[k.type]?.icon ?? '🃏'} ${esc(k.title)}</button>`).join('')}</td></tr>`,
    )
    .join('');
  const hist = S.history
    .slice(-60)
    .reverse()
    .map((h) => `<li class="${h.undone ? 'undone' : ''}"><span class="rtag">R${h.round}</span>${esc(h.text)}</li>`)
    .join('');
  const quick = `<div class="card"><h3>⇄ Swap gifts</h3>
    <div class="col">${playerSelect('qs-a', [], '— player A —')}${playerSelect('qs-b', [], '— player B —')}</div>
    <div class="row">${btn('quick-swap', '⇄ Swap these two', 'primary small')} ${btn('view-tools', 'Rotate / more tools…', 'ghost small')}</div>
    <p class="muted small">Logged as an exchange, so “Undo last” and KARMA still work. Shields are offered in Round 2.</p></div>`;
  return `${status}${quick}
  <div class="card"><h3>Board <span class="muted small">(seat · # · player · gift)</span></h3>
    <table class="board"><tbody>${rows}</tbody></table></div>
  <div class="card"><div class="row between"><h3>Exchange log</h3>${lastUndoable() ? btn('undo-last', '⏪ Undo last', 'small ghost') : ''}</div>
    ${hist ? `<ul class="log">${hist}</ul>` : '<p class="muted small">No exchanges yet.</p>'}</div>`;
}

// Random derangement of the given players' gifts: everyone ends up with someone else's.
function derangeMoves(ids) {
  let targets;
  do targets = shuffle(ids);
  while (targets.some((t, i) => t === ids[i]));
  return ids.map((id, i) => ({ giftId: P(id).giftId, from: id, to: targets[i] }));
}

const moveRows = (moves) => moves.map((m) => ({ name: tag(P(m.to)), gift: G(m.giftId)?.label ?? '?', from: P(m.from).name }));

// Who an automatic Heist Card targets, worked out from tonight's exchange history.
function autoTarget(action, me) {
  const ex = realExchanges(S);
  const tally = (fn) => {
    const n = {};
    for (const h of ex) for (const m of h.moves) for (const k of fn(h, m)) n[k] = (n[k] || 0) + 1;
    return n;
  };
  const leaders = (counts, exclude) => {
    const rows = Object.entries(counts).filter(([id, v]) => v > 0 && !exclude(id));
    const max = Math.max(0, ...rows.map(([, v]) => v));
    return { ids: rows.filter(([, v]) => v === max).map(([id]) => id), max };
  };
  if (action === 'mostrobbed') {
    const { ids, max } = leaders(tally((h, m) => (h.initiator !== m.from ? [m.from] : [])), (id) => id === me);
    return ids.length ? { ids, why: `lost a gift ${max}× tonight` } : { none: 'Nobody else has been robbed yet — nothing happens.' };
  }
  if (action === 'topthief') {
    const { ids, max } = leaders(tally((h, m) => (h.initiator && h.initiator === m.to && h.kind !== 'pass' ? [m.to] : [])), (id) => id === me);
    return ids.length ? { ids, why: `grabbed ${max} gift${max === 1 ? '' : 's'} with their own cards` } : { none: 'No other thieves on record — nothing happens.' };
  }
  if (action === 'hottest') {
    const { ids: gifts, max } = leaders(tally((h, m) => [m.giftId]), () => false);
    const holders = gifts.map((g) => S.players.find((p) => p.giftId === g)?.id).filter(Boolean);
    if (!holders.length) return { none: 'No gift has moved yet — nothing happens.' };
    if (holders.every((id) => id === me)) return { none: 'You already hold the most-stolen gift — nothing happens.' };
    return { ids: holders.filter((id) => id !== me), why: `holds a gift that moved ${max}× tonight` };
  }
  if (action === 'homesick') {
    const mine = S.gifts.find((g) => g.openedBy === me);
    const holder = mine && S.players.find((p) => p.giftId === mine.id);
    if (!holder) return { none: 'Your original gift can’t be found — nothing happens.' };
    if (holder.id === me) return { none: 'You already hold the gift you unwrapped — nothing happens.' };
    return { ids: [holder.id], why: `holds “${mine.label}”, the gift you unwrapped` };
  }
  return { none: '' };
}

function appointJudge(id) {
  const me = P(S.r3.current.playerId);
  const j = P(id);
  S.r3.current.judge = id;
  showOverlay('announce', { title: `⚖️ ${tag(j)} is the Judge!`, text: `${j.name}, look around the room… then decide who ${me.name} must swap gifts with. No appeals.` });
}

function revealHeist(id, fromDeck) {
  const c = heistDef(id);
  const cur = S.r3.current;
  cur.cardId = id;
  cur.fromDeck = fromDeck;
  showOverlay('card', { variant: 'heist', icon: c.icon, title: c.title, text: c.text, typeLabel: 'Heist Card', by: tag(P(cur.playerId)) });
}

// ---------------------------------------------------------------- actions
const actions = {
  'add-heist'() {
    S.heistDefs.push({ id: rid(), action: 'override', inDeck: true, icon: '🃏', title: 'NEW HEIST CARD', text: '' });
    commit();
  },
  'del-heist'(el) {
    S.heistDefs = S.heistDefs.filter((c) => c.id !== el.dataset.id);
    S.heistRemoved = [...new Set([...(S.heistRemoved ?? []), el.dataset.id])];
    commit();
  },
  async 'reset-heist'() {
    if ((await ask('Reset Heist Deck?', 'Restore every built-in card with its default wording and on/off setting? Cards you added will be removed.', ['Reset', 'Cancel'])) !== 0) return;
    S.heistDefs = DEFAULT_HEIST.map((c) => ({ ...c }));
    commit();
  },
  'open-display'() {
    window.open('/display', 'heist-display', 'width=1280,height=760');
  },
  'view-tools'() {
    ui.view = ui.view === 'tools' ? 'game' : 'tools';
    render();
  },
  'view-game'() {
    ui.view = 'game';
    render();
  },
  'clear-overlay'() {
    S.overlay = null;
    commit();
  },
  async reset() {
    const i = await ask('Reset the game?', 'This clears all gifts, numbers and exchanges.', ['Keep players & deck', 'Wipe everything', 'Cancel']);
    if (i === 2) return;
    const keep = i === 0 ? { setupNames: S.setupNames, cardDefs: S.cardDefs, heistDefs: S.heistDefs } : {};
    S = { ...fresh(S.rev), ...keep };
    ui.view = 'game';
    ui.wheelText = '';
    commit();
  },
  async 'goto-phase'(el) {
    const ph = el.dataset.phase;
    ui.view = 'game';
    if (ph === S.phase) return render();
    const label = PHASES.find((x) => x.id === ph).label;
    if ((await ask(`Jump to ${label}?`, 'This skips the normal flow (useful to fix mistakes). Gifts and history are kept.', ['Jump', 'Cancel'])) !== 0) return;
    if (ph !== 'setup' && !S.players.length) {
      const names = parseNames();
      if (names.length < 2) return ask('Need players', 'Add at least 2 player names in Setup first.');
      startR1(names);
    }
    if (ph === 'round2' && !S.r2.order.length) startR2();
    if (ph === 'round3' && S.r3.step === 'draw' && !S.r3.deck.length && !S.r3.current) S.r3 = freshR3();
    S.phase = ph;
    S.overlay = null;
    commit();
  },
  say(el) {
    const s = SCRIPT[el.dataset.key];
    showOverlay('announce', { title: s.title, text: s.text });
    commit();
  },

  // ---- setup
  'sample-names'() {
    S.setupNames = SAMPLE_NAMES.join('\n');
    commit();
  },
  'add-card'() {
    S.cardDefs.push({ id: rid(), type: 'steal', title: 'New card', text: '', qty: 1, keep: false });
    commit();
  },
  'del-card'(el) {
    S.cardDefs = S.cardDefs.filter((d) => d.id !== el.dataset.id);
    commit();
  },
  async 'reset-deck'() {
    if ((await ask('Reset Chaos Deck?', 'Replace all rows with the suggested 20-card mix?', ['Reset', 'Cancel'])) !== 0) return;
    S.cardDefs = DEFAULT_CHAOS.map((c) => ({ keep: false, ...c, id: rid() }));
    commit();
  },
  async 'start-r1'() {
    const names = parseNames();
    if (names.length < 2) return ask('Need players', 'Enter at least 2 player names.');
    const dupes = names.filter((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i);
    if (dupes.length) return ask('Duplicate names', `Please make names unique: <b>${esc([...new Set(dupes)].join(', '))}</b>`);
    if (names.length < 10 || names.length > 12) {
      if ((await ask('Player count', `The game is designed for 10–12 players; you have ${names.length}. Continue anyway?`, ['Continue', 'Cancel'])) !== 0) return;
    }
    if (S.players.length && S.gifts.length) {
      if ((await ask('Restart Round 1?', 'This clears all current gifts and exchanges.', ['Restart', 'Cancel'])) !== 0) return;
    }
    startR1(names);
    commit();
  },

  // ---- round 1
  'r1-random'() {
    const nums = shuffle(S.players.map((_, i) => i + 1));
    S.players.forEach((p, i) => (p.number = nums[i]));
    showOverlay('announce', { title: '🎲 Numbers drawn!', text: 'Find your number on the board. Player #1 picks a gift first.' });
    commit();
  },
  'r1-lock'() {
    const n = S.players.length;
    const nums = S.players.map((p) => p.number);
    if (!nums.every((x) => Number.isInteger(x) && x >= 1 && x <= n) || new Set(nums).size !== n)
      return ask('Check the numbers', `Every player needs a unique number from 1 to ${n}.`);
    S.r1 = { locked: true, order: [...S.players].sort((a, b) => a.number - b.number).map((p) => p.id), idx: 0 };
    S.overlay = null;
    commit();
  },
  'r1-unlock'() {
    S.r1.locked = false;
    commit();
  },
  'r1-unwrap'() {
    const r = S.r1;
    const p = P(r.order[r.idx]);
    if (!p) return;
    const label = val('#gift-label').trim() || `Gift ${r.idx + 1}`;
    const g = { id: rid(), label, openedBy: p.id };
    S.gifts.push(g);
    p.giftId = g.id;
    showOverlay('gift', { name: p.name, number: p.number, label });
    r.idx++;
    commit();
  },
  'r1-back'() {
    const r = S.r1;
    if (r.idx <= 0) return;
    r.idx--;
    const p = P(r.order[r.idx]);
    S.gifts = S.gifts.filter((g) => g.id !== p.giftId);
    p.giftId = null;
    S.overlay = null;
    commit();
  },
  async 'start-r2'() {
    const missing = S.players.filter((p) => !p.giftId);
    if (missing.length && (await ask('Not everyone has a gift', `${esc(missing.map((p) => p.name).join(', '))} still need a gift. Start anyway?`, ['Start anyway', 'Cancel'])) !== 0)
      return;
    startR2();
    commit();
  },

  // ---- round 2
  async 'r2-swap'() {
    const cur = currentPid(S);
    const t = val('#t-swap');
    if (!t) return ask('Choose a player', `Pick who ${esc(P(cur).name)} swaps with.`);
    await guardedSwap(cur, cur, t, 'swap');
  },
  'r2-shield'() {
    const p = P(currentPid(S));
    p.kept.push({ type: 'protect', title: 'Shield', text: 'Blocks one steal this round.', physical: true, uid: rid() });
    toast(`🛡 ${p.name} keeps a shield card face up`);
    commit();
  },
  async 'quick-swap'() {
    await guardedSwap(currentPid(S), val('#qs-a'), val('#qs-b'), 'swap');
  },
  'r2-draw'() {
    drawChaos();
    commit();
  },
  'r2-replace'() {
    discardCurrent();
    drawChaos();
    commit();
  },
  'r2-next'() {
    discardCurrent();
    S.r2.idx++;
    S.r2.turnActed = false;
    S.overlay = null;
    const t = r2Turn(S.r2);
    if (S.r2.idx < S.r2.order.length && t.k === 1 && t.lap > 1)
      showOverlay('announce', { title: `Round 2 — Lap ${t.lap}!`, text: `Back to #1. Everyone gets another turn — revenge time.` });
    commit();
  },
  'r2-prev'() {
    S.r2.idx = Math.max(0, S.r2.idx - 1);
    S.r2.turnActed = false;
    commit();
  },
  'r2-reopen'() {
    S.r2.idx = Math.max(0, S.r2.order.length - 1);
    commit();
  },
  'r2-keep'() {
    const c = S.r2.card;
    const p = P(currentPid(S));
    if (!c || c.kept) return;
    c.kept = true;
    p.kept.push(c);
    toast(`${CHAOS_TYPES[c.type]?.icon ?? '🃏'} ${p.name} keeps “${c.title}” face up`);
    S.overlay = null;
    commit();
  },
  async 'r2-steal'() {
    const cur = currentPid(S);
    const t = val('#t-steal');
    if (!t) return ask('Choose a player', 'Pick who to exchange with.');
    await guardedSwap(cur, cur, t, 'steal');
  },
  async 'r2-force'() {
    await guardedSwap(currentPid(S), val('#t-force-a'), val('#t-force-b'), 'force');
  },
  async 'any-swap'() {
    await guardedSwap(currentPid(S), val('#any-a'), val('#any-b'), 'swap');
  },
  'any-rotate'() {
    const ids = [val('#rot-a'), val('#rot-b'), val('#rot-c')];
    if (ids.some((x) => !x) || new Set(ids).size !== 3) return ask('Choose players', 'Pick three different players.');
    const names = ids.map((id) => P(id).name);
    exchange('rotate', currentPid(S), rotateMoves(ids), `🔄 Gifts rotated: ${names.join(' → ')} → ${names[0]}`);
    commit();
  },
  'r2-pass'(el) {
    const dir = el.dataset.dir;
    const ids = S.players.map((p) => p.id);
    if (dir === 'right') ids.reverse();
    exchange('pass', currentPid(S), rotateMoves(ids), `🔄 Everyone passed their gift to the ${dir.toUpperCase()}!`);
    commit();
  },
  async 'undo-last'() {
    const h = lastUndoable();
    if (!h) return ask('Nothing to undo', 'No exchanges yet.');
    if ((await ask('Reverse this exchange?', `<b>${esc(h.text)}</b>`, ['Reverse it', 'Cancel'])) !== 0) return;
    undo(h, currentPid(S));
    commit();
  },
  'use-kept'(el) {
    const p = P(el.dataset.pid);
    const k = p.kept.find((x) => x.uid === el.dataset.uid);
    if (!k) return;
    ask(`${esc(p.name)}’s “${esc(k.title)}”`, esc(k.text), ['Use / discard it', 'Cancel']).then((i) => {
      if (i !== 0) return;
      p.kept = p.kept.filter((x) => x !== k);
      S.r2.discard.push(k);
      const text = `${CHAOS_TYPES[k.type]?.icon ?? '🃏'} ${p.name} played “${k.title}”`;
      S.history.push({ id: rid(), round: roundNo(), kind: 'use', initiator: p.id, text, t: Date.now() });
      toast(text);
      commit();
    });
  },
  async coin() {
    const result = randInt(2) ? 'Heads' : 'Tails';
    showOverlay('coin', { result });
    commit();
    await ask('🪙 Coin flip', `<div class="big-result">${result}</div><p class="muted small center">The display reveals it after the flip.</p>`);
  },
  async dice() {
    const result = 1 + randInt(6);
    showOverlay('dice', { result });
    commit();
    await ask('🎲 Dice roll', `<div class="big-result">${result}</div>`);
  },
  rps() {
    showOverlay('rps');
    commit();
  },
  'r2-end'() {
    endR2();
    commit();
  },

  // ---- round 3
  'r3-photo'() {
    showOverlay('photo');
    commit();
  },
  async 'r3-reveal'() {
    if ((await ask('Reveal the Heist? 😈', 'GM 1 reads the line aloud as it appears on screen.', ['Reveal', 'Cancel'])) !== 0) return;
    const deck = S.heistDefs.filter((c) => c.inDeck).map((c) => c.id);
    Object.assign(S.r3, { step: 'draw', deck: shuffle(deck), bowl: S.players.map((p) => p.id), draws: [], current: null, ended: false });
    showOverlay('heist', { title: SCRIPT.heist.title, text: SCRIPT.heist.text });
    commit();
  },
  async 'r3-spin'() {
    const bowl = [...S.r3.bowl];
    if (!bowl.length) return;
    const idx = await runSpin(bowl.map((id) => tag(P(id))), 'Who strikes next?');
    setR3Player(bowl[idx]);
    commit();
  },
  'r3-manual'() {
    const v = val('#r3-pick');
    if (!v) return ask('Choose a player', 'Select whose number was drawn.');
    setR3Player(v);
    const p = P(v);
    showOverlay('announce', { title: `#${p.number} ${p.name}`, text: 'Your number has been drawn. Step up and draw a Heist Card…' });
    commit();
  },
  'r3-draw'() {
    if (!S.r3.deck.length) {
      // More draws than cards: reshuffle the in-deck cards so random draws keep working (repeats possible).
      S.r3.deck = shuffle(S.heistDefs.filter((c) => c.inDeck).map((c) => c.id));
      if (!S.r3.deck.length) return ask('Deck is empty', 'No cards are switched on for the random draw — pick one instead.');
      toast('🔀 Heist Deck reshuffled');
    }
    revealHeist(S.r3.deck.pop(), true);
    commit();
  },
  'r3-choose'(el) {
    const id = el.dataset.id;
    const i = S.r3.deck.indexOf(id);
    if (i >= 0) S.r3.deck.splice(i, 1);
    revealHeist(id, i >= 0);
    commit();
  },
  'r3-judge-set'() {
    const j = val('#t-judge');
    if (!j) return ask('Choose the Judge', 'Pick which player will be the Judge.');
    appointJudge(j);
    commit();
  },
  async 'r3-judge-spin'() {
    const me = S.r3.current.playerId;
    const pool = S.players.filter((p) => p.id !== me).map((p) => p.id);
    const i = await runSpin(pool.map((id) => tag(P(id))), 'Who will be the Judge?');
    appointJudge(pool[i]);
    commit();
  },
  'r3-judge-reset'() {
    S.r3.current.judge = null;
    S.overlay = null;
    commit();
  },
  'r3-judge-swap'() {
    const me = S.r3.current.playerId;
    const t = val('#t-verdict');
    if (!t) return ask('The verdict', 'Pick who the Judge chose.');
    const judge = P(S.r3.current.judge);
    exchange('judge', me, swapMoves(me, t), `⚖️ THE JUDGE! Judge ${judge.name} ruled: ${P(me).name} takes “${gl(t)}” from ${P(t).name} — ${P(t).name} gets “${gl(me)}”`);
    commit();
  },
  'r3-auto-swap'() {
    const me = S.r3.current.playerId;
    const t = val('#t-auto');
    if (!t) return;
    const c = heistDef(S.r3.current.cardId);
    exchange(c.action, me, swapMoves(me, t), `${c.icon} ${c.title}! ${P(me).name} takes “${gl(t)}” from ${P(t).name} — ${P(t).name} gets “${gl(me)}”`);
    commit();
  },
  async 'r3-roulette'() {
    const me = S.r3.current.playerId;
    const pool = S.players.filter((p) => p.id !== me).map((p) => p.id);
    const i = await runSpin(pool.map((id) => `${tag(P(id))}`), 'Gift Roulette — who gets robbed?');
    const t = pool[i];
    const c = heistDef(S.r3.current.cardId);
    exchange('roulette', me, swapMoves(me, t), `${c.icon} ${c.title}! The wheel chose ${P(t).name}: ${P(me).name} takes “${gl(t)}”, ${P(t).name} gets “${gl(me)}”`);
    commit();
  },
  'r3-snowglobe'() {
    const me = S.r3.current.playerId;
    const ids = S.players.filter((p) => p.giftId).map((p) => p.id);
    if (ids.length < 2) return;
    const moves = derangeMoves(ids);
    const rows = moveRows(moves);
    exchange('snowglobe', me, moves, `❄️ SNOW GLOBE! All ${ids.length} gifts shuffled.`);
    S.toast = null;
    showOverlay('shuffled', { title: '❄️ Snow Globe! Every gift shuffled', rows });
    commit();
  },
  'r3-rewind'() {
    const me = S.r3.current.playerId;
    const undone = [];
    for (let k = 0; k < 3; k++) {
      const h = lastUndoable();
      if (!h) break;
      undo(h, me);
      undone.push(h.text);
    }
    toast(`⏳ TIME MACHINE! ${undone.length} exchange${undone.length === 1 ? '' : 's'} reversed`);
    showOverlay('announce', { title: '⏳ Time Machine!', text: `These never happened: ${undone.join('  •  ')}` });
    commit();
  },
  'r3-group-show'() {
    const c = heistDef(S.r3.current.cardId);
    const ids = S.r3.current.group?.picked ?? [];
    showOverlay('picked', { kicker: `${c.icon} ${c.title}`, title: 'Stand up, squad!', sub: 'Your gifts are about to be shuffled.', names: ids.map((id) => tag(P(id))) });
    commit();
  },
  'r3-group-shuffle'() {
    const me = S.r3.current.playerId;
    const c = heistDef(S.r3.current.cardId);
    const ids = S.r3.current.group?.picked ?? [];
    if (ids.length < 2) return ask('Need 2 or more', 'Tick at least 2 players to shuffle.');
    const moves = derangeMoves(ids);
    const rows = moveRows(moves);
    exchange('group', me, moves, `${c.icon} ${c.title}! ${rows.map((r) => `${r.name} gets “${r.gift}”`).join(' · ')}`);
    S.toast = null;
    showOverlay('shuffled', { title: `${c.icon} ${c.title} shuffled!`, rows });
    commit();
  },
  'r3-dice-roll'() {
    const roll = 1 + randInt(6);
    S.r3.current.dice = { roll, picked: [] };
    showOverlay('dice', { result: roll });
    commit();
  },
  'r3-dice-set'(el) {
    const roll = Number(el.dataset.n);
    S.r3.current.dice = { roll, picked: [] };
    showOverlay('announce', { title: `🎲 Rolled ${roll}!`, text: roll < 2 ? 'Only one player… lucky escape — nothing happens!' : `${roll} players are about to lose their gifts…` });
    commit();
  },
  'r3-dice-reset'() {
    S.r3.current.dice = null;
    S.overlay = null;
    commit();
  },
  'r3-dice-pick'() {
    const d = S.r3.current.dice;
    d.picked = shuffle(S.players.map((p) => p.id)).slice(0, Math.min(d.roll, S.players.length));
    showOverlay('picked', { roll: d.roll, names: d.picked.map((id) => tag(P(id))) });
    commit();
  },
  'r3-dice-shuffle'() {
    const me = S.r3.current.playerId;
    const d = S.r3.current.dice;
    const ids = d.picked;
    if (ids.length < 2) return ask('Pick players', 'Select at least 2 players to shuffle.');
    const moves = derangeMoves(ids);
    const rows = moveRows(moves);
    exchange('dice', me, moves, `🎲 ROLL OF FATE (${d.roll})! ${rows.map((r) => `${r.name} gets “${r.gift}”`).join(' · ')}`);
    S.toast = null; // the 'shuffled' screen already lists every move
    showOverlay('shuffled', { roll: d.roll, rows });
    commit();
  },
  'r3-undraw'() {
    const cur = S.r3.current;
    if (!cur?.cardId || cur.acted) return;
    if (cur.fromDeck) S.r3.deck = shuffle([...S.r3.deck, cur.cardId]);
    cur.cardId = null;
    cur.dice = null;
    cur.judge = null;
    cur.group = null;
    cur.fromDeck = false;
    S.overlay = null;
    commit();
  },
  'r3-draws'(el) {
    const r = S.r3;
    const min = Math.max(1, r.draws.length + (r.current ? 1 : 0));
    r.maxDraws = Math.min(S.players.length, Math.max(min, r.maxDraws + Number(el.dataset.d)));
    commit();
  },
  'r3-more'() {
    S.r3.maxDraws = S.r3.draws.length + 1;
    S.r3.ended = false;
    commit();
  },
  'r3-override'() {
    const me = S.r3.current.playerId;
    const t = val('#t-over');
    if (!t) return ask('Choose a player', 'Pick who to exchange with.');
    const c = heistDef(S.r3.current.cardId);
    exchange('override', me, swapMoves(me, t), `${c.icon} ${c.title}! ${P(me).name} took “${gl(t)}” from ${P(t).name} — ${P(t).name} gets “${gl(me)}”`);
    commit();
  },
  'r3-karma'(el) {
    const me = S.r3.current.playerId;
    const holder = S.players.find((p) => p.giftId === el.dataset.gift);
    if (!holder) return;
    exchange('karma', me, swapMoves(me, holder.id), `☯️ KARMA! ${P(me).name} reclaimed “${gl(holder.id)}” from ${holder.name} — ${holder.name} gets “${gl(me)}”`);
    commit();
  },
  'r3-collateral'(el) {
    const me = S.r3.current.playerId;
    const a = val('#col-a'), b = val('#col-b');
    if (!a || !b || a === b) return ask('Choose players', 'Pick two different players.');
    const ids = el.dataset.dir === 'fwd' ? [me, a, b] : [me, b, a];
    const names = ids.map((id) => P(id).name);
    const c = heistDef(S.r3.current.cardId);
    exchange('collateral', me, rotateMoves(ids), `${c.icon} ${c.title}! Gifts rotated ${names.join(' → ')} → ${names[0]}`);
    commit();
  },
  'r3-miracle'() {
    const r = S.r3;
    r.draws.push({ playerId: r.current.playerId, cardId: r.current.cardId });
    r.current = null;
    r.ended = true;
    r.miracle = true;
    showOverlay('announce', { title: '🌟 Christmas Miracle! 🌟', text: 'Nothing happens. Everyone keeps their current gift. The heist is over!' });
    commit();
  },
  'r3-next'() {
    const r = S.r3;
    r.draws.push({ playerId: r.current.playerId, cardId: r.current.cardId });
    r.current = null;
    if (r.draws.length >= r.maxDraws || !r.bowl.length) r.ended = true;
    S.overlay = null;
    commit();
  },
  'r3-final'() {
    S.phase = 'final';
    showOverlay('final');
    commit();
  },

  // ---- tools
  'tool-wheel-players'() {
    ui.wheelText = S.players.map(tag).join('\n');
    render();
  },
  'tool-wheel-yesno'() {
    ui.wheelText = 'Yes\nNo\nYes\nNo';
    render();
  },
  async 'tool-spin'() {
    const entries = ui.wheelText.split('\n').map((s) => s.trim()).filter(Boolean);
    if (entries.length < 2) return ask('Need entries', 'Add at least 2 entries, one per line.');
    await runSpin(entries, ui.wheelTitle || 'Spin the wheel!', { broadcast: $('#wheel-display').checked });
  },
  'tool-announce'() {
    if (!ui.annTitle && !ui.annText) return ask('Empty announcement', 'Type a title or message first.');
    showOverlay('announce', { title: ui.annTitle, text: ui.annText });
    commit();
  },
  'rename-player'(el) {
    const p = P(el.dataset.pid);
    const old = p.name;
    const v = prompt(`Fix the name for player #${p.number ?? '?'}`, old)?.trim();
    if (!v || v === old) return;
    if (S.players.some((o) => o !== p && o.name.toLowerCase() === v.toLowerCase())) return ask('Name already used', `There is already a player called “${v}”.`);
    p.name = v;
    // Fix the name in the exchange log and in the Setup list too.
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu');
    for (const h of S.history) if (h.text) h.text = h.text.replace(re, `$1${v}`);
    S.setupNames = S.setupNames.split('\n').map((l) => (l.trim() === old ? v : l)).join('\n');
    toast(`✏️ ${old} → ${v}`);
    commit();
  },
  'rename-gift'(el) {
    const g = G(el.dataset.gift);
    const v = prompt('Gift description', g.label);
    if (v && v.trim()) {
      g.label = v.trim();
      commit();
    }
  },
};

// ---------------------------------------------------------------- events
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  e.preventDefault();
  const fn = actions[el.dataset.action];
  if (!fn) return;
  try {
    await fn(el);
  } catch (err) {
    console.error(err);
    ask('Oops', esc(err.message));
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'use-app-deck') {
    S.settings = { ...S.settings, chaosDeck: t.checked ? 'app' : 'physical' };
    commit();
  } else if (t.id === 'names') {
    S.setupNames = t.value;
    save(S);
    $('#name-count').textContent = countText(parseNames().length);
    $('#side').innerHTML = sideHTML();
  } else if (t.dataset.cardId) {
    const d = S.cardDefs.find((x) => x.id === t.dataset.cardId);
    const f = t.dataset.field;
    d[f] = t.type === 'checkbox' ? t.checked : f === 'qty' ? Math.max(0, parseInt(t.value, 10) || 0) : t.value;
    save(S);
    $('#deck-summary').innerHTML = deckSummaryHTML();
  } else if (t.dataset.groupPick) {
    const cur = S.r3.current;
    if (!cur) return;
    const g = (cur.group ??= { picked: [] });
    const id = t.dataset.groupPick;
    g.picked = t.checked ? [...new Set([...g.picked, id])] : g.picked.filter((x) => x !== id);
    commit();
  } else if (t.dataset.dicePick) {
    const d = S.r3.current?.dice;
    if (!d) return;
    const id = t.dataset.dicePick;
    d.picked = t.checked ? [...new Set([...d.picked, id])] : d.picked.filter((x) => x !== id);
    commit();
  } else if (t.dataset.heistId) {
    const c = heistDef(t.dataset.heistId);
    if (t.dataset.field === 'title' && /\n/.test(t.value)) t.value = t.value.replace(/\n/g, ' ');
    c[t.dataset.field] = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.field === 'inDeck') return commit(); // re-render so the card moves between groups
    save(S);
    $('#heist-summary').textContent = heistSummary();
  } else if (t.dataset.numId) {
    P(t.dataset.numId).number = t.value === '' ? null : parseInt(t.value, 10);
    save(S);
    $('#side').innerHTML = sideHTML();
  } else if (t.id === 'wheel-text') ui.wheelText = t.value;
  else if (t.id === 'wheel-title') ui.wheelTitle = t.value;
  else if (t.id === 'ann-title') ui.annTitle = t.value;
  else if (t.id === 'ann-text') ui.annText = t.value;
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'gift-label') {
    e.preventDefault();
    actions['r1-unwrap']();
  }
});

(async function init() {
  S = loadLocal() || (await loadRemote()) || fresh();
  // Upgrade games saved by an older version of the console.
  if (!S.heistDefs) S.heistDefs = DEFAULT_HEIST.map((c) => ({ ...c }));
  // Add any new built-in cards from this version (unless the GM deleted them on purpose).
  for (const def of DEFAULT_HEIST)
    if (!S.heistDefs.some((c) => c.id === def.id) && !(S.heistRemoved ?? []).includes(def.id)) S.heistDefs.push({ ...def });
  if (S.r3 && S.r3.maxDraws == null) S.r3.maxDraws = R3_DRAWS;
  S.migrations = S.migrations ?? [];
  // v3: default draws went from 3 to 5 (only if the finale hasn't started yet).
  if (!S.migrations.includes('draws-5')) {
    if (S.r3 && !S.r3.draws?.length && !S.r3.current && S.r3.maxDraws === 3) S.r3.maxDraws = Math.min(R3_DRAWS, Math.max(1, S.players.length || R3_DRAWS));
    S.migrations.push('draws-5');
  }
  // v2: Round 2 is now #1 → #N, two laps.
  if (S.r2?.order?.length && !S.r2.laps && S.players.length) {
    Object.assign(S.r2, r2Order());
    S.r2.idx = Math.min(S.r2.idx, S.r2.order.length);
  }
  // v2: OVERRIDE and CHRISTMAS MIRACLE are off by default now (one-time, so a GM can still re-tick them).
  if (!S.migrations.includes('deck-v2')) {
    for (const c of S.heistDefs) if (c.id === 'override' || c.id === 'miracle') c.inDeck = false;
    S.migrations.push('deck-v2');
  }
  if (!S.settings) S.settings = { chaosDeck: 'physical' };
  save(S); // push to server so displays get the current state
  render();
})();
