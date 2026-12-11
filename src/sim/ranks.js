// Ranks and the lord's royalty. Every business has a rank from 1 to 5 in its profession.
// Ranks are earned at week end; a player can buy into a profession part way up.
import { RANKS, TRADES, QUARRY, MASON, CONFIG, INTERIOR_ITEMS } from './data.js';
import { addCoin, getCoin } from './accounts.js';
import { sellPrice, buyPrice } from './market.js';
import { onTheRoad, levelInfo } from './quarry.js';

export function rankName(biz, rank = biz.rank) {
  const list = RANKS.names[biz.trade] || RANKS.names.other;
  return list[Math.max(1, Math.min(5, rank)) - 1];
}

const isPlayer = (b) => b.owner === 'player';
const quarryTrade = (b) => !!TRADES[b.trade].quarry;

// Furniture (at today's material prices) and paid-for extensions, at a share of their cost,
// less wages owed but not yet paid.
export function fixedValue(state, biz) {
  let cost = biz.builtValue || 0;
  for (const grid of [biz.interior, biz.pit]) {
    if (!grid) continue;
    for (const it of grid.items) {
      for (const [g, q] of Object.entries(INTERIOR_ITEMS[it.type].cost || {})) cost += q * buyPrice(state, g);
    }
  }
  return cost * RANKS.assetShare - (biz.wagesOwed || 0);
}

// The player's net worth: coin, stock (in storage and on carts), claims, furniture and
// extensions, less wages owed.
export function netWorth(state) {
  let n = state.player.coin;
  const mine = state.businesses.filter(isPlayer);
  for (const b of mine) {
    n += fixedValue(state, b);
    for (const [g, q] of Object.entries(b.stock)) n += q * sellPrice(state, g, b);
    for (const [g, q] of Object.entries(onTheRoad(b))) n += q * sellPrice(state, g, b);
  }
  // Claims keep their purchase price as land.
  for (const c of state.claims || []) if (mine.some((b) => b.id === c.owner)) n += c.price;
  return Math.round(n);
}

// What one business is worth toward its rank. The player's businesses share the player's purse.
export function rankWorth(state, biz) {
  if (isPlayer(biz)) return netWorth(state);
  let n = getCoin(state, biz) + fixedValue(state, biz);
  for (const [g, q] of Object.entries(biz.stock)) n += q * sellPrice(state, g, biz);
  for (const c of state.claims || []) if (c.owner === biz.id) n += c.price;
  return Math.round(n);
}

// Each requirement for the next rank, with whether it is met. null at rank 5.
export function rankProgress(state, biz) {
  const next = (biz.rank || 1) + 1;
  const need = RANKS.needs[next - 1];
  if (!need) return null;
  const items = [];
  const worth = rankWorth(state, biz);
  items.push({ text: `Net worth ${need.worth.toLocaleString('en-US')}`, have: worth.toLocaleString('en-US'), ok: worth >= need.worth });
  if (need.days) {
    const days = state.day - (biz.since || 1);
    items.push({ text: `${need.days} days in business`, have: `${days}`, ok: days >= need.days });
  }
  const claims = (state.claims || []).filter((c) => c.owner === biz.id);
  if (quarryTrade(biz) && need.claimSeason) {
    const best = Math.max(0, ...claims.map((c) => c.worked || 0));
    items.push({ text: `A claim worked for a season (${CONFIG.daysPerSeason} days)`, have: `${best} days`, ok: best >= CONFIG.daysPerSeason });
  }
  if (quarryTrade(biz) && need.claims) items.push({ text: `${need.claims} claims`, have: `${claims.length}`, ok: claims.length >= need.claims });
  if (quarryTrade(biz) && need.rep && isPlayer(biz)) {
    const tier = QUARRY.repTiers.filter((t) => t.min <= need.rep).at(-1);
    const rep = state.player.reputation || 0;
    items.push({ text: `Reputation ${tier.name}`, have: `${Math.round(rep)}`, ok: rep >= need.rep });
  }
  if (biz.trade === 'stoneworker') {
    const cut = biz.cut || {};
    if (need.cutGood) items.push({ text: `${need.cutGood} Block (Good) or better cut`, have: `${(cut.goodblock || 0) + (cut.fineblock || 0)}`, ok: (cut.goodblock || 0) + (cut.fineblock || 0) >= need.cutGood });
    if (need.cutFine) items.push({ text: `${need.cutFine} Block (Fine) cut`, have: `${cut.fineblock || 0}`, ok: (cut.fineblock || 0) >= need.cutFine });
    if (need.crewLevel) {
      const best = Math.max(-1, ...(biz.crew || []).map((w) => levelInfo(w).lv));
      items.push({ text: `A ${MASON.levels[need.crewLevel].name.toLowerCase()} mason or better on the crew`, have: best >= 0 ? MASON.levels[best].name.toLowerCase() : 'nobody', ok: best >= need.crewLevel });
    }
    if (need.greatWork) items.push({ text: 'Help finish a great work (deliver at least a tenth of it)', have: `${biz.greatWorks || 0}`, ok: (biz.greatWorks || 0) >= need.greatWork });
  }
  if (need.guild) items.push({ text: 'An invitation from the guild (comes at a season end once the rest is met)', have: biz.guildInvited ? 'invited' : 'not yet', ok: !!biz.guildInvited });
  return { next, items, ok: items.every((i) => i.ok) };
}

// The highest rank any other owner holds in this profession.
export function topRankOthers(state, biz) {
  return Math.max(0, ...state.businesses.filter((b) => b.trade === biz.trade && b.owner !== biz.owner).map((b) => b.rank || 1));
}

// How far up you can buy: rank 2 if the top owner is rank 3 or 4, rank 3 if the top owner is rank 5.
export function buyCap(state, biz) {
  const top = topRankOthers(state, biz);
  if (top >= 5) return 3;
  if (top >= 3) return 2;
  return 1;
}

export function buyQuote(state, biz) {
  const next = (biz.rank || 1) + 1;
  const price = RANKS.buyPrice[next];
  const cap = buyCap(state, biz);
  if (!price || next > cap) {
    const top = topRankOthers(state, biz);
    return { ok: false, next, price, reason: next > 3 ? 'Ranks above 3 can only be earned' : top < 3 ? 'Nobody in this trade is rank 3 or higher, so there is no one to buy in from' : `The top ${TRADES[biz.trade].name.toLowerCase()} is rank ${top}. Buying up to rank ${next} needs someone at rank 5.` };
  }
  return { ok: true, next, price };
}

export function buyRank(state, biz, log) {
  const q = buyQuote(state, biz);
  if (!q.ok) return q;
  if (getCoin(state, biz) < q.price) return { ok: false, reason: `Needs ${q.price} coin` };
  addCoin(state, biz, -q.price, `Buying in: ${rankName(biz, q.next)}`);
  biz.rank = q.next;
  log(state, `You bought your way in as a ${rankName(biz).toLowerCase()} (rank ${biz.rank}).`, 'good');
  return { ok: true, cost: q.price };
}

export function weeklyRoyalty(biz, state) {
  const claims = (state.claims || []).filter((c) => c.owner === biz.id);
  const pits = claims.reduce((a, c) => a + c.pits, 0);
  return RANKS.royalty[(biz.rank || 1) - 1] + claims.length * RANKS.royaltyPerClaim + pits * RANKS.royaltyPerPit;
}

// Week end: the lord takes his cut, then anyone who has earned a rank goes up one.
export function ranksWeekly(state, log) {
  for (const b of state.businesses) {
    const due = weeklyRoyalty(b, state);
    if (due) addCoin(state, b, -due, "Lord's royalty");
    const p = rankProgress(state, b);
    if (p && p.ok) {
      b.rank = p.next;
      if (isPlayer(b)) log(state, `Your ${TRADES[b.trade].site.toLowerCase()} has earned rank ${b.rank}: ${rankName(b)}.`, 'good');
      else if (b.rank >= 3) log(state, `${b.name} is now a rank ${b.rank} ${TRADES[b.trade].name.toLowerCase()}.`);
    }
  }
}

// Season end: the guild invites anyone who meets everything else for rank 5.
export function ranksSeasonly(state, log) {
  for (const b of state.businesses) {
    if ((b.rank || 1) !== 4 || b.guildInvited) continue;
    const p = rankProgress(state, b);
    if (p && p.items.filter((i) => !i.text.startsWith('An invitation')).every((i) => i.ok)) {
      b.guildInvited = true;
      if (isPlayer(b)) log(state, 'The guild has sent you an invitation. You will join at the end of the week.', 'good');
    }
  }
}
