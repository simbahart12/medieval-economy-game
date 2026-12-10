// Mining claims: rock outcrops outside town. Any quarry can buy one, open more
// pits in it (each dearer than the last), and cart the stone home.
// The digging itself runs in quarry.js, which treats each claim as a dig site.
import { QUARRY, CLAIMS, TRADES, RANKS } from './data.js';
import { rngNext, rngInt } from './rng.js';
import { addCoin, getCoin } from './accounts.js';

export function makeClaims() {
  return CLAIMS.sites.map((d) => ({
    id: d.id, name: d.name, x: d.x, y: d.y, travel: d.travel, price: d.price, bonus: d.bonus,
    owner: null, ownerName: null, pits: 0, supports: 100, water: 0, pumps: 0,
    layer: 0, face: 0, left: QUARRY.layers.map((l) => Math.round(l.stone * d.stone)), dig: null,
  }));
}

export function claimAt(state, x, y) {
  const n = CLAIMS.size;
  return (state.claims || []).find((c) => x >= c.x && x < c.x + n && y >= c.y && y < c.y + n) || null;
}

export function getClaim(state, id) {
  return (state.claims || []).find((c) => c.id === id) || null;
}

// Coin to open the next pit in a claim.
export function pitCost(c) {
  return Math.round(CLAIMS.pitBase * CLAIMS.pitGrowth ** Math.max(0, c.pits - 1));
}

export function stoneLeft(c) {
  return Math.round(c.left.reduce((a, b) => a + Math.max(0, b), 0));
}

// The claims a business owns add to how many miners it can hire.
export function syncSlots(state, biz) {
  biz.claimSlots = (state.claims || []).filter((c) => c.owner === biz.id).reduce((a, c) => a + c.pits * CLAIMS.minersPerPit, 0);
}

export function buyClaim(state, biz, id) {
  const c = getClaim(state, id);
  if (!c) return { ok: false, reason: 'No such claim' };
  if (c.owner != null) return { ok: false, reason: c.owner === biz.id ? 'You already own it' : `${c.ownerName} owns it` };
  if (!canBuyClaim(state, biz)) return { ok: false, reason: `A second claim needs rank ${RANKS.claimRank}` };
  if (getCoin(state, biz) < c.price) return { ok: false, reason: `Needs ${c.price} coin` };
  addCoin(state, biz, -c.price, `Claim: ${c.name}`);
  c.owner = biz.id;
  c.ownerName = biz.name;
  c.pits = 1;
  syncSlots(state, biz);
  return { ok: true, cost: c.price };
}

// Rank 1 may own one claim; expanding (more claims, more pits) needs rank 2.
export function canBuyClaim(state, biz) {
  return (biz.rank || 1) >= RANKS.claimRank || !(state.claims || []).some((c) => c.owner === biz.id);
}

export function openPit(state, biz, id) {
  const c = getClaim(state, id);
  if (!c || c.owner !== biz.id) return { ok: false, reason: 'You do not own that claim' };
  if ((biz.rank || 1) < RANKS.claimRank) return { ok: false, reason: `More pits need rank ${RANKS.claimRank}` };
  if (c.pits >= CLAIMS.maxPits) return { ok: false, reason: `${c.name} has room for ${CLAIMS.maxPits} pits at most` };
  const cost = pitCost(c);
  if (getCoin(state, biz) < cost) return { ok: false, reason: `Needs ${cost} coin` };
  addCoin(state, biz, -cost, `New pit at ${c.name}`);
  c.pits++;
  syncSlots(state, biz);
  return { ok: true, cost };
}

// Week end: quarries run by other owners, and outside companies, buy up free claims.
export function claimsWeekly(state, addLog) {
  const claims = state.claims || [];
  for (const b of state.businesses) {
    if (b.owner !== 'npc' || !TRADES[b.trade].quarry) continue;
    for (const c of claims) {
      if (c.owner === b.id && c.pits < CLAIMS.npcMaxPits && getCoin(state, b) > pitCost(c) + CLAIMS.npcCoinBuffer && rngNext(state) < CLAIMS.npcPitChance) {
        addCoin(state, b, -pitCost(c), `New pit at ${c.name}`);
        c.pits++;
      }
    }
    const free = claims.filter((c) => c.owner == null).sort((a, c) => a.price - c.price);
    if (free.length && canBuyClaim(state, b) && getCoin(state, b) > free[0].price + CLAIMS.npcCoinBuffer && rngNext(state) < CLAIMS.npcBuyChance) {
      const c = free[0];
      addCoin(state, b, -c.price, `Claim: ${c.name}`);
      Object.assign(c, { owner: b.id, ownerName: b.name, pits: 1 });
      addLog(state, `${b.name} bought the ${c.name} claim outside town.`, 'warn');
    }
  }
  const free = claims.filter((c) => c.owner == null);
  const held = claims.filter((c) => typeof c.owner === 'string' && c.owner.startsWith('rival:')).length;
  if (free.length > CLAIMS.rivalKeepFree && held < CLAIMS.rivalMax && rngNext(state) < CLAIMS.rivalChance) {
    const c = free[rngInt(state, free.length)];
    const name = CLAIMS.rivals[rngInt(state, CLAIMS.rivals.length)];
    Object.assign(c, { owner: `rival:${name}`, ownerName: name, pits: 1 + rngInt(state, 2) });
    addLog(state, `${name}, from outside town, bought the ${c.name} claim. Free claims are getting scarce.`, 'warn');
  }
}

// Season end: an outside company may give a claim up. Its stone stays dug out.
export function claimsSeasonly(state, addLog) {
  for (const c of state.claims || []) {
    if (typeof c.owner !== 'string' || !c.owner.startsWith('rival:') || rngNext(state) >= CLAIMS.rivalLeaveChance) continue;
    // Outsiders worked it for a while: some of the top stone is gone.
    c.left[c.face] = Math.round(c.left[c.face] * 0.7);
    addLog(state, `${c.ownerName} gave up the ${c.name} claim. It is for sale again.`, 'good');
    Object.assign(c, { owner: null, ownerName: null, pits: 0, supports: 100, water: 0, pumps: 0, worked: 0 });
  }
}
