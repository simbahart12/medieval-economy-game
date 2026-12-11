// Businesses: workers, production, and the simple rules NPC owners follow.
import { TRADES, RECIPES, GOODS, BUILDING_TYPES, CONFIG, NPC_NAMES, CUSTOMERS, RANKS, goodName } from './data.js';
import { defaultInterior, defaultPit, defaultYard, shopLayout } from './interior.js';
import { rngNext, rngInt } from './rng.js';
import { addCoin, getCoin, freeSpace, workerSlots, laborPool } from './accounts.js';
import { marketBuy, marketSell, buyPrice, sellPrice } from './market.js';
import { initQuarry, runQuarry, addWorker, removeWorker, npcQuarry, contractReserve, season } from './quarry.js';
import { initMason, runMason, masonCapacity, isMason, recipeCap } from './mason.js';
import { commissionReserve } from './commissions.js';
import { worksBonus } from './greatworks.js';

export function newId(state) {
  return state.nextId++;
}

export function createBusiness(state, { trade, owner, building, workers }) {
  const t = TRADES[trade];
  const [iw, ih] = BUILDING_TYPES[building.type].interior;
  const staff = workers ?? t.startWorkers;
  const ownerName = owner === 'player' ? 'Your' : `${NPC_NAMES[state.businesses.length % NPC_NAMES.length]}'s`;
  const biz = {
    id: newId(state),
    trade,
    owner,
    name: `${ownerName} ${t.site.toLowerCase()}`,
    buildingId: building.id,
    coin: owner === 'player' ? 0 : CONFIG.npcStartCoin,
    stock: {},
    workers: staff,
    wagesOwed: 0,
    weekNet: 0,
    plan: defaultPlan(trade),
    autoBuy: true,
    autoSell: true,
    interior: defaultInterior(trade, iw, ih, Math.max(staff, 2), () => newId(state)),
    ledger: { current: [], last: [] },
    report: { made: {}, used: {}, note: '' },
    lastReport: { made: {}, used: {}, note: '' },
    // A second business in a trade you already run starts at your rank there.
    rank: owner === 'player'
      ? Math.max(1, ...state.businesses.filter((b) => b.owner === 'player' && b.trade === trade).map((b) => b.rank || 1))
      : RANKS.npcStartRank,
    since: state.day,
  };
  const pit = BUILDING_TYPES[building.type].pit;
  if (pit) biz.pit = defaultPit(pit[0], pit[1], () => newId(state));
  if (t.yard) biz.pit = defaultYard(t.yard[0], t.yard[1], staff, () => newId(state));
  building.businessId = biz.id;
  state.businesses.push(biz);
  if (t.quarry) initQuarry(state, biz);
  if (isMason(biz)) initMason(state, biz);
  return biz;
}

export function defaultPlan(trade) {
  return { ...(TRADES[trade].defaultPlan || {}) };
}

export function laborCapacity(biz) {
  if (biz.crew && isMason(biz)) return masonCapacity(biz);
  return biz.workers * (TRADES[biz.trade].laborPerWorker || 0);
}

export function planLabor(biz) {
  let n = 0;
  for (const [r, count] of Object.entries(biz.plan)) n += RECIPES[r].labor * count;
  return n;
}

// Inputs the plan needs beyond current stock (intermediates made earlier in the plan count).
export function planInputNeeds(biz) {
  const running = { ...biz.stock };
  const need = {};
  let labor = laborCapacity(biz);
  for (const r of TRADES[biz.trade].recipes || []) {
    const rec = RECIPES[r];
    for (let i = 0; i < (biz.plan[r] || 0) && labor >= rec.labor; i++) {
      labor -= rec.labor;
      for (const [g, q] of Object.entries(rec.inputs)) {
        const have = running[g] || 0;
        if (have < q) need[g] = (need[g] || 0) + (q - have);
        running[g] = Math.max(0, have - q);
      }
      for (const [g, q] of Object.entries(rec.outputs)) running[g] = (running[g] || 0) + q;
    }
  }
  return need;
}

function note(report, made, good, qty) {
  report[made ? 'made' : 'used'][good] = (report[made ? 'made' : 'used'][good] || 0) + qty;
}

export function runProduction(state, biz) {
  const t = TRADES[biz.trade];
  const rep = biz.report;
  if (t.kind === 'extract') {
    if (biz.owner === 'npc') {
      const out = t.outputs[0];
      if (state.market.goods[out].stock > GOODS[out].target * 2) {
        rep.note = 'No buyers: the market is flooded';
        return;
      }
    }
    if (t.quarry) {
      if (biz.owner === 'npc') npcQuarry(biz);
      runQuarry(state, biz, note);
      return;
    }
    for (const [g, per] of Object.entries(t.yieldPerWorker)) {
      const n = Math.min(per * biz.workers, freeSpace(biz));
      if (n <= 0 && biz.workers > 0) rep.note = 'Storage full';
      if (n > 0) {
        biz.stock[g] = (biz.stock[g] || 0) + n;
        note(rep, true, g, n);
      }
    }
  } else if (t.kind === 'craft' && biz.crew && isMason(biz)) {
    runMason(state, biz, note);
  } else if (t.kind === 'craft') {
    let labor = laborCapacity(biz);
    for (const r of t.recipes) {
      const rec = RECIPES[r];
      for (let i = 0; i < (biz.plan[r] || 0); i++) {
        if (labor < rec.labor) break;
        const hasInputs = Object.entries(rec.inputs).every(([g, q]) => (biz.stock[g] || 0) >= q);
        if (!hasInputs) { rep.note = `Ran out of ${goodName(Object.keys(rec.inputs)[0])}`; break; }
        const inQty = Object.values(rec.inputs).reduce((a, b) => a + b, 0);
        const outQty = Object.values(rec.outputs).reduce((a, b) => a + b, 0);
        if (outQty - inQty > freeSpace(biz)) { rep.note = 'Storage full'; break; }
        labor -= rec.labor;
        for (const [g, q] of Object.entries(rec.inputs)) { biz.stock[g] -= q; note(rep, false, g, q); }
        for (const [g, q] of Object.entries(rec.outputs)) { biz.stock[g] = (biz.stock[g] || 0) + q; note(rep, true, g, q); }
      }
    }
  }
}

export function autoBuyInputs(state, biz) {
  const need = planInputNeeds(biz);
  for (const [g, q] of Object.entries(need)) {
    const got = marketBuy(state, biz, g, q);
    // Say why the crew may sit idle: no coin is the usual reason.
    if (got < q && getCoin(state, biz) < buyPrice(state, g) && biz.owner === 'player') {
      biz.report.broke = `No coin to buy ${goodName(g)}, so the crew could not work. Wages are still owed.`;
    }
  }
}

export function sellOutputs(state, biz) {
  // A player quarry holds back stone promised to contracts.
  const hold = biz.owner === 'player' && TRADES[biz.trade].quarry ? contractReserve(state) : biz.commissions ? commissionReserve(biz) : {};
  for (const g of TRADES[biz.trade].outputs) {
    if (GOODS[g].shopOnly) continue; // only customers at the shop buy these
    const n = (biz.stock[g] || 0) - (hold[g] || 0);
    if (n > 0) marketSell(state, biz, g, n);
  }
}

// Does this business sell goods the market does not trade? Then it keeps a shop for them.
export function hasShop(biz) {
  return TRADES[biz.trade].outputs.some((g) => GOODS[g].shopOnly);
}

// Walk-in customers: more shop floor and more appeal bring more of them.
export function customersExpected(biz, state = null) {
  const tiles = biz.interior.w * biz.interior.h;
  const sea = state && biz.quarry ? season(state).customers : 1;
  const works = state ? 1 + worksBonus(state, 'customers') : 1;
  return tiles * CUSTOMERS.perFloorTile * shopLayout(biz.interior).mult * sea * works;
}

// Customers come in, buy the shop-only goods they want at the full price, and leave.
export function serveCustomers(state, biz) {
  if (!hasShop(biz)) return;
  const hold = biz.owner === 'player' && TRADES[biz.trade].quarry ? contractReserve(state) : biz.commissions ? commissionReserve(biz) : {};
  const e = customersExpected(biz, state);
  const came = Math.floor(e) + (rngNext(state) < e - Math.floor(e) ? 1 : 0);
  const wants = Object.entries((CUSTOMERS.wantsBy || {})[biz.trade] || CUSTOMERS.wants);
  let served = 0;
  for (let i = 0; i < came; i++) {
    let r = rngNext(state);
    let want = wants[wants.length - 1][0];
    for (const [g, p] of wants) { if (r < p) { want = g; break; } r -= p; }
    const qty = CUSTOMERS.buys[0] + rngInt(state, CUSTOMERS.buys[1] - CUSTOMERS.buys[0] + 1);
    // If the shop is out of what they came for, they take another grade.
    const order = [want, ...wants.map(([g]) => g).filter((g) => g !== want)];
    for (const g of order) {
      const avail = (biz.stock[g] || 0) - (hold[g] || 0);
      const n = Math.min(qty, avail);
      if (n <= 0) continue;
      biz.stock[g] -= n;
      state.market.goods[g].used += n;
      addCoin(state, biz, n * buyPrice(state, g), 'Shop customers');
      served++;
      break;
    }
  }
  biz.report.customers = { came, served };
}

export function canHire(state, biz) {
  if (biz.workers >= workerSlots(biz)) {
    return { ok: false, reason: biz.quarry ? 'The pit is full. Make it bigger, or buy a claim outside town and open pits there.' : biz.pit ? 'No free banker benches. Place another bench in the yard.' : 'No free work stations. Place another station inside.' };
  }
  if (laborPool(state) <= 0) return { ok: false, reason: 'Nobody in town is looking for work. The town needs more homes.' };
  return { ok: true };
}

// ---- NPC owners ----

// Pick today's batches by profit margin, leaning toward goods the market is short of.
export function npcCraftPlan(state, biz) {
  const t = TRADES[biz.trade];
  const scores = {};
  for (const r of t.recipes) {
    const rec = RECIPES[r];
    if (rec.product && isMason(biz) && !recipeCap(biz, r)) continue; // no station for it
    let outVal = 0;
    let inCost = 0;
    for (const [g, q] of Object.entries(rec.outputs)) outVal += q * sellPrice(state, g, biz);
    for (const [g, q] of Object.entries(rec.inputs)) inCost += q * buyPrice(state, g);
    const wage = (CONFIG.wagePerDay * rec.labor) / t.laborPerWorker;
    const margin = outVal - inCost - wage;
    const out = Object.keys(rec.outputs)[0];
    const m = state.market.goods[out];
    if (margin <= 0 || m.stock > GOODS[out].target * 1.5) continue;
    const shortage = Math.min(3, GOODS[out].target / Math.max(m.stock, 1));
    scores[r] = (margin / rec.labor) * shortage;
  }
  const plan = {};
  let labor = laborCapacity(biz);
  for (;;) {
    let best = null;
    for (const r of Object.keys(scores)) {
      if (RECIPES[r].labor <= labor && (!best || scores[r] > scores[best])) best = r;
    }
    if (!best) break;
    plan[best] = (plan[best] || 0) + 1;
    labor -= RECIPES[best].labor;
    scores[best] *= 0.8;
  }
  return plan;
}

export function npcDailyStaffing(state, biz) {
  const t = TRADES[biz.trade];
  if (biz.workers < t.startWorkers && canHire(state, biz).ok) addWorker(state, biz);
}

export function npcWeeklyReview(state, biz) {
  const t = TRADES[biz.trade];
  const out = t.outputs[0];
  const short = out ? state.market.goods[out].stock < GOODS[out].target : true;
  if (biz.weekNet < 0 && biz.workers > 1) removeWorker(biz);
  else if (biz.weekNet > CONFIG.wagePerDay * 7 && short && canHire(state, biz).ok) addWorker(state, biz);
  else if (getCoin(state, biz) < 0 && biz.workers > 1) removeWorker(biz);
}

export function npcPrepare(state, biz) {
  const t = TRADES[biz.trade];
  npcDailyStaffing(state, biz);
  if (t.kind === 'craft') {
    biz.plan = npcCraftPlan(state, biz);
    autoBuyInputs(state, biz);
  }
}
