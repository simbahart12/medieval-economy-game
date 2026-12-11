// Cheats for testing. They change the state like any other action, so they
// are recorded in the journal and a replay does them too.
import { GOODS } from './data.js';

export function devCoin(state, amount) {
  state.player.coin += Math.round(amount);
  return { ok: true };
}

export function devGood(state, bizId, good, qty) {
  const b = state.businesses.find((x) => x.id === bizId && x.owner === 'player');
  if (!b || !GOODS[good]) return { ok: false, reason: 'Unknown business or good' };
  b.stock[good] = Math.max(0, (b.stock[good] || 0) + Math.round(qty));
  return { ok: true };
}

export function devPopulation(state, n) {
  state.town.population = Math.max(0, state.town.population + Math.round(n));
  return { ok: true };
}
