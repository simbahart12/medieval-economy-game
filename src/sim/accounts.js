// Coin, storage and ledger helpers shared by every business.
// Player businesses share one purse (state.player.coin); NPC businesses each have their own.
import { TRADES } from './data.js';
import { round1 } from './rng.js';
import { interiorStats } from './interior.js';

export function getCoin(state, biz) {
  return biz.owner === 'player' ? state.player.coin : biz.coin;
}

export function addCoin(state, biz, amount, label) {
  amount = round1(amount);
  if (biz.owner === 'player') state.player.coin = round1(state.player.coin + amount);
  else biz.coin = round1(biz.coin + amount);
  biz.weekNet = round1((biz.weekNet || 0) + amount);
  if (label) {
    const line = biz.ledger.current.find((l) => l.label === label);
    if (line) line.amount = round1(line.amount + amount);
    else biz.ledger.current.push({ label, amount });
  }
}

export function storageUsed(biz) {
  return Object.values(biz.stock).reduce((a, b) => a + b, 0);
}

export function storageCap(biz) {
  return TRADES[biz.trade].baseStorage + interiorStats(biz).storage;
}

export function freeSpace(biz) {
  return Math.max(0, storageCap(biz) - storageUsed(biz));
}

export function workerSlots(biz) {
  return interiorStats(biz).slots;
}

export function totalWorkers(state) {
  return state.businesses.reduce((a, b) => a + b.workers, 0);
}

export function laborPool(state) {
  return Math.max(0, state.town.population - totalWorkers(state));
}
