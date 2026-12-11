// The mason yard: a crew of masons cuts stone into graded blocks.
// Skill decides how fast they work, how often a cut cracks into rubble, and whether
// a Good or Fine cut comes out a grade off. Pure rules on the state object.
import { MASON, QUARRY, TRADES, RECIPES, GOODS, INTERIOR_ITEMS, GRADES, BLOCK_OF, productId, goodName } from './data.js';
import { buyPrice, sellPrice } from './market.js';
import { rngNext, round1, clamp } from './rng.js';
import { freeSpace, addCoin, getCoin } from './accounts.js';
import { pitCount, itemCells } from './interior.js';
import { newMiner, levelInfo, moraleMult, moraleTarget, crewLeaves, isRestDay, seasonOf } from './quarry.js';

// The same good one grade lower or higher (blocks and carved products).
function shift(good, by) {
  const g = GOODS[good];
  const grade = GRADES[GRADES.indexOf(g.quality) + by];
  if (!grade) return null;
  return g.product ? productId(g.product, grade) : BLOCK_OF[grade];
}

// Carving stations in the yard, by product.
export function stationsFor(biz, product) {
  return (biz.pit ? biz.pit.items : []).filter((i) => INTERIOR_ITEMS[i.type].carves === product).length;
}

// How many of this recipe the yard can do in a day (carvings are limited by stations).
export function recipeCap(biz, recipe) {
  const rec = RECIPES[recipe];
  return rec.product ? stationsFor(biz, rec.product) * MASON.perStation : Infinity;
}

export function isMason(biz) {
  return biz.trade === 'stoneworker';
}

export function initMason(state, biz) {
  biz.pay = 'fair';
  biz.restDay = false;
  biz.lastAle = -99;
  biz.cut = { block: 0, goodblock: 0, fineblock: 0 };
  biz.tools = { cond: 100, tier: 'common' };
  biz.supply = {};
  biz.commissions = [];
  biz.crew = [];
  for (let i = 0; i < biz.workers; i++) biz.crew.push(newMiner(state, i === 0 ? MASON.levels[1].xp : 0, 'mason'));
}

// ---------- Tools ----------

export function toolTier(biz) {
  return MASON.tools.tiers[(biz.tools && biz.tools.tier) || 'common'];
}

// Blunt tools: slower work and more cracks. NPC yards keep their tools in order.
export function toolWear(biz) {
  const cond = biz.owner === 'player' && biz.tools ? biz.tools.cond : 100;
  const b = MASON.tools.blunt;
  if (cond >= b) return { speed: 1, crack: 1 };
  return { speed: 0.6 + 0.4 * (cond / b), crack: 1 + (b - cond) / b };
}

export function mendQuote(biz) {
  const pts = Math.max(0, 100 - Math.round(biz.tools.cond));
  return { pts, coin: Math.round(pts * MASON.tools.mendCoinPerPoint * toolTier(biz).mendMult) };
}

export function mendMasonTools(state, biz) {
  const q = mendQuote(biz);
  if (!q.pts) return { ok: false, reason: 'The tools are already sharp' };
  if (getCoin(state, biz) < q.coin) return { ok: false, reason: `Needs ${q.coin} coin` };
  addCoin(state, biz, -q.coin, 'Mending tools');
  biz.tools.cond = 100;
  return { ok: true, cost: q.coin };
}

export function buyMasonTools(state, biz, tier) {
  const T = MASON.tools;
  const t = T.tiers[tier];
  if (!t) return { ok: false, reason: 'No such tools' };
  if (T.order.indexOf(tier) <= T.order.indexOf(biz.tools.tier)) return { ok: false, reason: 'You already have tools this good' };
  if (getCoin(state, biz) < t.cost) return { ok: false, reason: `Needs ${t.cost} coin` };
  addCoin(state, biz, -t.cost, `Bought ${t.name.toLowerCase()}`);
  biz.tools = { cond: 100, tier };
  return { ok: true, cost: t.cost };
}

// ---------- Benches ----------

// Yard layout: each bench, its tier, and what stands next to it.
export function yardLayout(biz) {
  const items = biz.pit ? biz.pit.items : [];
  const near = (a, b) => itemCells(a).some((p) => itemCells(b).some((q) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) <= 1));
  return items.filter((i) => i.type === 'bench').map((b) => {
    const tier = MASON.benchTiers[b.tier || 0];
    const stack = items.some((i) => i.type === 'stack' && near(b, i));
    const frame = items.some((i) => i.type === 'frame' && near(b, i));
    return { id: b.id, tier: b.tier || 0, stack, frame, speed: (1 + tier.speed) * (stack ? 1 + MASON.stackBonus : 1), crack: tier.crack * (frame ? MASON.frameCrack : 1) };
  });
}

const NO_SEAT = { speed: 1, crack: 1 };

// The most skilled masons take the best seats.
export function seatOf(biz) {
  const s = yardLayout(biz).sort((a, b) => b.speed - a.speed || a.crack - b.crack).flatMap((b) => [b, b]);
  const order = [...biz.crew].sort((a, b) => b.xp - a.xp);
  const map = new Map();
  order.forEach((w, i) => map.set(w.id, s[i] || NO_SEAT));
  return map;
}

export function benchUpgradeQuote(state, biz, itemId) {
  const it = biz.pit && biz.pit.items.find((i) => i.id === itemId && i.type === 'bench');
  if (!it) return { ok: false, reason: 'No such bench' };
  const next = MASON.benchTiers[(it.tier || 0) + 1];
  if (!next) return { ok: false, reason: 'This bench is as good as it gets', item: it };
  let coin = next.cost.coin;
  const take = {};
  for (const [g, q] of Object.entries(next.cost)) {
    if (g === 'coin') continue;
    const have = Math.min(q, biz.stock[g] || 0);
    take[g] = have;
    coin += (q - have) * buyPrice(state, g);
    if (q - have > state.market.goods[g].stock) return { ok: false, reason: `The market is short of ${goodName(g)}`, item: it, next };
  }
  return { ok: true, item: it, next, coin, take };
}

export function upgradeBench(state, biz, itemId) {
  const q = benchUpgradeQuote(state, biz, itemId);
  if (!q.ok) return q;
  if (getCoin(state, biz) < q.coin) return { ok: false, reason: `Needs ${q.coin} coin` };
  for (const [g, n] of Object.entries(q.take)) if (n) biz.stock[g] -= n;
  for (const [g, n] of Object.entries(q.next.cost)) if (g !== 'coin' && n > q.take[g]) state.market.goods[g].stock -= n - q.take[g];
  addCoin(state, biz, -q.coin, `Upgraded to ${q.next.name.toLowerCase()}`);
  q.item.tier = (q.item.tier || 0) + 1;
  biz.builtValue = (biz.builtValue || 0) + q.coin; // counts toward net worth like furniture
  return { ok: true, cost: q.coin };
}

// ---------- Wages ----------

export function masonWage(biz, w) {
  return QUARRY.pay[biz.pay].wage + MASON.wageByLevel[levelInfo(w).lv];
}

// ---------- Stone deliveries ----------

export function supplyPrice(good) {
  return Math.round(GOODS[good].base * MASON.supply.premium);
}

export function setSupply(state, biz, good, qty) {
  if (!MASON.supply.goods.includes(good)) return { ok: false, reason: 'No deliveries of that' };
  if (qty && !MASON.supply.sizes.includes(qty)) return { ok: false, reason: 'Pick one of the load sizes' };
  biz.supply = biz.supply || {};
  if (!qty) { delete biz.supply[good]; return { ok: true }; }
  const first = !biz.supply[good];
  biz.supply[good] = qty;
  if (first) deliver(state, biz, good, qty, true); // the first load comes right away
  return { ok: true };
}

function deliver(state, biz, good, qty, first = false) {
  addCoin(state, biz, -MASON.supply.fee, 'Delivery fees');
  const price = supplyPrice(good);
  const n = Math.max(0, Math.min(qty, freeSpace(biz), Math.floor(getCoin(state, biz) / price)));
  if (n > 0) {
    biz.stock[good] = (biz.stock[good] || 0) + n;
    addCoin(state, biz, -n * price, `Delivered ${goodName(good)}`);
  }
  if (n < qty && biz.owner === 'player') {
    addLog(state, `${first ? 'First' : 'This week\'s'} ${goodName(good)} delivery: only ${n} of ${qty} taken (${freeSpace(biz) <= 0 ? 'no room in storage' : 'not enough coin'}).`, 'bad');
  }
}

// Week end: standing orders arrive.
export function masonWeekly(state, biz) {
  for (const [g, q] of Object.entries(biz.supply || {})) deliver(state, biz, g, q);
}

// One mason's work for a day.
export function masonLabor(biz, w, seat = null) {
  if (w.hurt) return 0;
  const st = seat || seatOf(biz).get(w.id) || NO_SEAT;
  return TRADES[biz.trade].laborPerWorker * levelInfo(w).speed * moraleMult(w.morale) * yardSpeed(biz)
    * toolTier(biz).speed * toolWear(biz).speed * st.speed;
}

// Saw pits in the yard speed up all cutting.
export function yardSpeed(biz) {
  return 1 + pitCount(biz, 'sawpit', MASON.maxSawpits) * MASON.sawpitBonus;
}

// The yard's work for a day, as a whole number.
export function masonCapacity(biz) {
  return Math.round(biz.crew.reduce((a, w) => a + masonLabor(biz, w), 0));
}

// Odds for a cut of this recipe by this mason.
export function cutOdds(w, recipe, biz = null) {
  const lv = levelInfo(w);
  const grade = RECIPES[recipe].grade;
  let crack = lv.crack * MASON.crackGrade[grade];
  let fine = true;
  if (biz) {
    const seat = (biz.crew && seatOf(biz).get(w.id)) || NO_SEAT;
    crack *= seat.crack;
    if (biz.tools) { crack *= toolTier(biz).crack * toolWear(biz).crack; fine = toolTier(biz).fine || biz.owner !== 'player'; }
  }
  return {
    crack: Math.min(0.9, crack),
    down: grade !== 'Rough' ? lv.botch : 0,
    up: grade === 'Good' && fine ? lv.eye : 0,
  };
}

// Fine blocks need good tools (NPC yards are assumed to have them).
export function canCutFine(biz) {
  return biz.owner !== 'player' || toolTier(biz).fine;
}

// Expected share of each result across the crew, best mason first (what the plan will see).
export function yardOdds(biz, recipe) {
  const w = bestMason(biz);
  return w ? cutOdds(w, recipe, biz) : { crack: 0, down: 0, up: 0 };
}

// What one cut is worth today, on average: the stone it uses at today's price, against
// what the block (or, if it cracks, the rubble) fetches. Shop goods sell at full price to customers.
export function cutValue(state, biz, recipe) {
  const rec = RECIPES[recipe];
  const o = yardOdds(biz, recipe);
  const worth = (g) => (GOODS[g].shopOnly ? buyPrice(state, g) : sellPrice(state, g, biz));
  let cost = 0;
  let inQty = 0;
  for (const [g, q] of Object.entries(rec.inputs)) { cost += q * buyPrice(state, g); inQty += q; }
  const out = Object.keys(rec.outputs)[0];
  const ok = 1 - o.crack;
  let value = ok * (1 - o.down - o.up) * worth(out);
  const rub = MASON.rubble[rec.grade];
  if (o.down) value += ok * o.down * worth(shift(out, -1));
  if (o.up) value += ok * o.up * worth(shift(out, 1));
  value += (ok * rub + o.crack * inQty * rub) * worth('rubble');
  return { cost, value, profit: value - cost };
}

function bestMason(biz) {
  let best = null;
  for (const w of biz.crew) if (!w.hurt && (!best || w.xp > best.xp)) best = w;
  return best;
}

export function runMason(state, biz, note) {
  const rep = biz.report;
  const t = TRADES[biz.trade];
  rep.cracked = 0;
  rep.botched = 0;
  rep.better = 0;
  if (isRestDay(state, biz)) {
    rep.note = 'Rest day: the yard is quiet';
  } else {
    // Each mason has a day's work. The finest stone goes to the most skilled hands.
    const seat = seatOf(biz);
    const hands = biz.crew.filter((w) => !w.hurt).map((w) => ({ w, left: masonLabor(biz, w, seat.get(w.id)) }))
      .sort((a, b) => b.w.xp - a.w.xp);
    let total = Math.round(hands.reduce((a, h) => a + h.left, 0));
    const order = [...t.recipes].sort((a, b) => RECIPES[b].labor - RECIPES[a].labor);
    const carved = {};
    for (const r of order) {
      const rec = RECIPES[r];
      if (rec.grade === 'Fine' && biz.plan[r] && !canCutFine(biz)) { rep.note = 'Fine work needs good tools. Buy them on the Tools tab.'; continue; }
      if (biz.plan[r] && !recipeCap(biz, r)) { rep.note = `${GOODS[r].resource} needs a ${INTERIOR_ITEMS[Object.keys(INTERIOR_ITEMS).find((k) => INTERIOR_ITEMS[k].carves === rec.product)].name.toLowerCase()} in the yard.`; continue; }
      const rub = MASON.rubble[rec.grade];
      for (let i = 0; i < (biz.plan[r] || 0); i++) {
        if (rec.product && (carved[rec.product] || 0) >= recipeCap(biz, r)) break;
        if (total < rec.labor) break;
        const hasInputs = Object.entries(rec.inputs).every(([g, q]) => (biz.stock[g] || 0) >= q);
        if (!hasInputs) { rep.note = `Ran out of ${goodName(Object.keys(rec.inputs)[0])}`; break; }
        const inQty = Object.values(rec.inputs).reduce((a, b) => a + b, 0);
        const worst = Math.max(1 + rub, inQty * rub) - inQty;
        if (worst > freeSpace(biz)) { rep.note = 'Storage full'; break; }
        // The cutter is the most skilled mason with work left; the others help finish the job.
        const cutter = hands.find((h) => h.left > 0) || hands[0];
        let need = rec.labor;
        total -= need;
        for (const h of hands) { const k = Math.min(h.left, need); h.left -= k; need -= k; if (need <= 0) break; }
        for (const [g, q] of Object.entries(rec.inputs)) { biz.stock[g] -= q; note(rep, false, g, q); }
        if (rec.product) carved[rec.product] = (carved[rec.product] || 0) + 1;
        const odds = cutOdds(cutter.w, r, biz);
        const roll = rngNext(state);
        let rubble;
        if (roll < odds.crack) {
          rubble = inQty * rub;
          rep.cracked++;
        } else {
          let out = Object.keys(rec.outputs)[0];
          const g2 = rngNext(state);
          if (g2 < odds.down) { out = shift(out, -1); rep.botched++; } else if (g2 < odds.down + odds.up) { out = shift(out, 1); rep.better++; }
          biz.stock[out] = (biz.stock[out] || 0) + 1;
          note(rep, true, out, 1);
          biz.cut[out] = (biz.cut[out] || 0) + 1;
          rubble = rub;
        }
        biz.stock.rubble = (biz.stock.rubble || 0) + rubble;
        if (biz.owner === 'player' && biz.tools) biz.tools.cond = round1(Math.max(0, biz.tools.cond - MASON.tools.wearPerCut * toolTier(biz).wear));
        note(rep, true, 'rubble', rubble);
      }
    }
    // Experience: a master on the crew teaches faster.
    const hasMaster = biz.crew.some((w) => levelInfo(w).toNext == null);
    for (const w of biz.crew) {
      if (w.hurt) continue;
      const before = levelInfo(w).lv;
      w.xp = round1(w.xp + (hasMaster && before < 2 ? QUARRY.mentorXp : 1));
      const after = levelInfo(w);
      if (after.lv > before && biz.owner === 'player') addLog(state, `${w.name} is now a ${after.name.toLowerCase()} mason.`, 'good');
    }
    const bits = [];
    if (rep.cracked) bits.push(`${rep.cracked} cut${rep.cracked === 1 ? '' : 's'} cracked into rubble`);
    if (rep.botched) bits.push(`${rep.botched} came out a grade lower`);
    if (rep.better) bits.push(`${rep.better} came out Fine`);
    if (rep.broke) rep.note = rep.broke;
    if (bits.length && !rep.note) rep.note = `${bits.join(', ')}.`.replace(/^./, (c) => c.toUpperCase());
  }
  // Morale drifts toward what the pay and conditions deserve.
  biz.season = seasonOf(state);
  for (const w of biz.crew) {
    const target = moraleTarget(biz, w);
    w.morale = round1(clamp(w.morale + (target - w.morale) * QUARRY.moraleDrift, 0, 100));
  }
  crewLeaves(state, biz);
}

function note(report, made, good, qty) {
  report[made ? 'made' : 'used'][good] = (report[made ? 'made' : 'used'][good] || 0) + qty;
}

function addLog(state, text, kind = 'info') {
  state.log.unshift({ day: state.day, text, kind });
  if (state.log.length > 80) state.log.length = 80;
}
