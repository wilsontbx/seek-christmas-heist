// Helpers shared by the GM console and the display.
import { PHASE_TITLES } from './data.js';

export const findP = (S, id) => S.players.find((p) => p.id === id);
export const findG = (S, id) => S.gifts.find((g) => g.id === id);
export const tag = (p) => (p ? (p.number != null ? `#${p.number} ${p.name}` : p.name) : '?');
export const giftLabel = (S, p) => findG(S, p?.giftId)?.label ?? '';

export function currentPid(S) {
  if (S.phase === 'round1' && S.r1.locked) return S.r1.order[S.r1.idx] ?? null;
  if (S.phase === 'round2') return S.r2.order[S.r2.idx] ?? null;
  if (S.phase === 'round3') return S.r3.current?.playerId ?? null;
  return null;
}

// Round 3 is a secret: before the reveal, the display pretends the game is over.
export function screenTitle(S) {
  if (S.phase === 'round3' && S.r3.step === 'photo')
    return { title: 'That’s a wrap! 🎄', sub: 'Everyone hold up your gifts for the group photo 📸' };
  return PHASE_TITLES[S.phase];
}

export const realExchanges = (S) => S.history.filter((h) => h.moves && !h.undone && h.kind !== 'undo');

export function stats(S) {
  const ex = realExchanges(S);
  const giftMoves = {};
  const lost = {};
  for (const h of ex)
    for (const m of h.moves) {
      giftMoves[m.giftId] = (giftMoves[m.giftId] || 0) + 1;
      if (h.initiator !== m.from) lost[m.from] = (lost[m.from] || 0) + 1;
    }
  const top = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1])[0];
  const tg = top(giftMoves);
  const tv = top(lost);
  return {
    exchanges: ex.length,
    topGift: tg ? { gift: findG(S, tg[0]), n: tg[1] } : null,
    topVictim: tv ? { player: findP(S, tv[0]), n: tv[1] } : null,
    homeAgain: S.players.filter((p) => p.giftId && findG(S, p.giftId)?.openedBy === p.id),
  };
}

// Round 2 position: lap number and seat within the lap.
export function r2Turn(r) {
  const per = r.per || r.order.length || 1;
  return { lap: Math.floor(r.idx / per) + 1, laps: r.laps ?? 1, k: (r.idx % per) + 1, per };
}
