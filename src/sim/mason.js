// The mason yard: a crew of masons cuts stone into graded blocks.
// Skill decides how fast they work, how often a cut cracks into rubble, and whether
// a Good or Fine cut comes out a grade off. Pure rules on the state object.
import { MASON, QUARRY, TRADES, RECIPES, GOODS, goodName } from './data.js';
import { buyPrice, sellPrice } from './market.js';
import { rngNext, round1, clamp } from './rng.js';
import { freeSpace } from './accounts.js';
import { pitCount } from './interior.js';
import { newMiner, levelInfo, moraleMult, moraleTarget, crewLeaves, isRestDay, seasonOf } from './quarry.js';

const DOWN = { fineblock: 'goodblock', goodblock: 'block' };

export function isMason(biz) {
  return biz.trade === 'stoneworker';
}

export function initMason(state, biz) {
  biz.pay = 'fair';
  biz.restDay = false;
  biz.lastAle = -99;
  biz.cut = { block: 0, goodblock: 0, fineblock: 0 };
  biz.crew = [];
  for (let i = 0; i < biz.workers; i++) biz.crew.push(newMiner(state, i === 0 ? MASON.levels[1].xp : 0, 'mason'));
}

// One mason's work for a day.
export function masonLabor(biz, w) {
  if (w.hurt) return 0;
  return TRADES[biz.trade].laborPerWorker * levelInfo(w).speed * moraleMult(w.morale) * yardSpeed(biz);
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
  const frames = biz ? pitCount(biz, 'frame', MASON.maxFrames) : 0;
  return {
    crack: lv.crack * MASON.crackGrade[recipe] * Math.pow(MASON.frameCrack, frames),
    down: DOWN[recipe] ? lv.botch : 0,
    up: recipe === 'goodblock' ? lv.eye : 0,
  };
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
  if (o.down) value += ok * o.down * worth(DOWN[out]);
  if (o.up) value += ok * o.up * worth('fineblock');
  value += (ok * MASON.rubble[recipe] + o.crack * inQty * MASON.rubble[recipe]) * worth('rubble');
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
    const hands = biz.crew.filter((w) => !w.hurt).map((w) => ({ w, left: masonLabor(biz, w) }))
      .sort((a, b) => b.w.xp - a.w.xp);
    let total = Math.round(hands.reduce((a, h) => a + h.left, 0));
    const order = [...t.recipes].sort((a, b) => RECIPES[b].labor - RECIPES[a].labor);
    for (const r of order) {
      const rec = RECIPES[r];
      for (let i = 0; i < (biz.plan[r] || 0); i++) {
        if (total < rec.labor) break;
        const hasInputs = Object.entries(rec.inputs).every(([g, q]) => (biz.stock[g] || 0) >= q);
        if (!hasInputs) { rep.note = `Ran out of ${goodName(Object.keys(rec.inputs)[0])}`; break; }
        const inQty = Object.values(rec.inputs).reduce((a, b) => a + b, 0);
        const worst = Math.max(1 + MASON.rubble[r], inQty * MASON.rubble[r]) - inQty;
        if (worst > freeSpace(biz)) { rep.note = 'Storage full'; break; }
        // The cutter is the most skilled mason with work left; the others help finish the job.
        const cutter = hands.find((h) => h.left > 0) || hands[0];
        let need = rec.labor;
        total -= need;
        for (const h of hands) { const k = Math.min(h.left, need); h.left -= k; need -= k; if (need <= 0) break; }
        for (const [g, q] of Object.entries(rec.inputs)) { biz.stock[g] -= q; note(rep, false, g, q); }
        const odds = cutOdds(cutter.w, r, biz);
        const roll = rngNext(state);
        let rubble;
        if (roll < odds.crack) {
          rubble = inQty * MASON.rubble[r];
          rep.cracked++;
        } else {
          let out = Object.keys(rec.outputs)[0];
          const g2 = rngNext(state);
          if (g2 < odds.down) { out = DOWN[out]; rep.botched++; } else if (g2 < odds.down + odds.up) { out = 'fineblock'; rep.better++; }
          biz.stock[out] = (biz.stock[out] || 0) + 1;
          note(rep, true, out, 1);
          biz.cut[out] = (biz.cut[out] || 0) + 1;
          rubble = MASON.rubble[r];
        }
        biz.stock.rubble = (biz.stock.rubble || 0) + rubble;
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
