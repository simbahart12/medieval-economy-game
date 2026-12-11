// Commissions for a mason: townsfolk ask for one carved piece (or a few) of a set grade
// by a deadline, and pay well over the shop price. Finishing on time builds reputation.
// Pure rules on the state object.
import { MASON, GOODS, PRODUCTS, productId } from './data.js';
import { rngNext, rngInt, clamp } from './rng.js';
import { addCoin } from './accounts.js';
import { repTier } from './quarry.js';

const C = () => MASON.commissions;

export function commissionReserve(biz) {
  const hold = {};
  for (const c of biz.commissions || []) if (c.status === 'active') hold[c.good] = (hold[c.good] || 0) + c.qty;
  return hold;
}

function offer(state, biz) {
  const rep = state.player.reputation || 0;
  const clients = C().clients.filter((c) => (c.minRep || 0) <= rep);
  const client = clients[rngInt(state, clients.length)];
  const product = client.goods[rngInt(state, client.goods.length)];
  const r = rngNext(state);
  const grade = r < C().roughShare ? 'Rough' : rep >= C().fineRep && r > 1 - C().fineShare ? 'Fine' : 'Good';
  const good = productId(product, grade);
  const qty = 1 + rngInt(state, PRODUCTS[product].blocks >= 3 ? 1 : 3);
  const pay = Math.round(qty * GOODS[good].base * C().payMult);
  const days = C().days[0] + rngInt(state, C().days[1] - C().days[0] + 1);
  biz.commissions.push({
    id: state.nextId++, client: client.name, note: client.note, good, qty, pay, days,
    status: 'offered', offeredDay: state.day, due: null,
  });
}

// Daily: offers come and go, finished pieces are handed over, late ones fail.
export function commissionsDaily(state, biz) {
  if (!biz.commissions) biz.commissions = [];
  const list = biz.commissions;
  for (const c of list) {
    if (c.status === 'offered' && state.day - c.offeredDay >= C().offerDays) c.status = 'expired';
    if (c.status !== 'active') continue;
    if ((biz.stock[c.good] || 0) >= c.qty) {
      biz.stock[c.good] -= c.qty;
      state.market.goods[c.good].used += c.qty;
      addCoin(state, biz, c.pay, 'Commissions');
      c.status = 'done';
      changeRep(state, C().repDone);
      log(state, `${c.client} collected ${c.qty} ${GOODS[c.good].short} and paid ${c.pay} coin.`, 'good');
    } else if (state.day > c.due) {
      c.status = 'failed';
      changeRep(state, -C().repFail);
      log(state, `You missed the deadline for ${c.client}'s ${GOODS[c.good].short}. Your name suffers.`, 'bad');
    }
  }
  const open = list.filter((c) => c.status === 'offered').length;
  const active = list.filter((c) => c.status === 'active').length;
  if (open < C().maxOffers && active < C().maxActive && rngNext(state) < C().offerChance) {
    offer(state, biz);
    log(state, 'A new commission is waiting on the Jobs tab.');
  }
  // Keep the list short: drop old finished entries.
  biz.commissions = list.filter((c) => c.status === 'offered' || c.status === 'active' || state.day - (c.due ?? c.offeredDay) < 14);
}

export function acceptCommission(state, biz, id) {
  const c = (biz.commissions || []).find((x) => x.id === id && x.status === 'offered');
  if (!c) return { ok: false, reason: 'That offer is gone' };
  if (biz.commissions.filter((x) => x.status === 'active').length >= C().maxActive) return { ok: false, reason: `You can take on ${C().maxActive} commissions at a time` };
  c.status = 'active';
  c.due = state.day + c.days;
  return { ok: true };
}

export function declineCommission(state, biz, id) {
  const c = (biz.commissions || []).find((x) => x.id === id && x.status === 'offered');
  if (!c) return { ok: false, reason: 'That offer is gone' };
  c.status = 'declined';
  return { ok: true };
}

function changeRep(state, d) {
  const before = repTier(state.player.reputation).name;
  state.player.reputation = clamp(state.player.reputation + d, 0, 100);
  const after = repTier(state.player.reputation).name;
  if (after !== before) log(state, `You are now known as ${after.toLowerCase()} in town.`, d > 0 ? 'good' : 'bad');
}

function log(state, text, kind = 'info') {
  state.log.unshift({ day: state.day, text, kind });
  if (state.log.length > 80) state.log.length = 80;
}
