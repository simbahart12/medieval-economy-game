// Great works: long town projects (a wall, a bridge, a church tower) built in stages.
// Each stage asks for stone goods. Masons of high enough rank deliver from stock and are
// paid per piece; masons from the region deliver too, so stages finish without you.
// When a work is done the town gains a lasting effect, and those who delivered share a bonus.
// Pure rules on the state object.
import { GREAT_WORKS, GOODS } from './data.js';
import { addCoin } from './accounts.js';
import { commissionReserve } from './commissions.js';
import { repTier } from './quarry.js';
import { clamp } from './rng.js';

const GW = GREAT_WORKS;

export function initGreatWorks(state) {
  if (!state.greatWorks) state.greatWorks = { current: null, next: GW.firstDay, done: [] };
  return state.greatWorks;
}

export function workDef(id) {
  return GW.works.find((w) => w.id === id);
}

// The running work's current stage, with what is still needed per good.
export function currentStage(state) {
  const cur = state.greatWorks && state.greatWorks.current;
  if (!cur) return null;
  const def = workDef(cur.id);
  const stage = def.stages[cur.stage];
  const left = {};
  for (const [g, n] of Object.entries(stage.needs)) left[g] = Math.max(0, n - (cur.delivered[g] || 0));
  return { def, stage, cur, left, dueDay: cur.stageStart + stage.days };
}

// Sum of a town effect (pop, use, customers) over finished works.
export function worksBonus(state, key) {
  let n = 0;
  for (const d of (state.greatWorks && state.greatWorks.done) || []) n += workDef(d.id)[key] || 0;
  return n;
}

function value(g, n) {
  return GOODS[g].base * n;
}

export function piecePay(good, qty) {
  return Math.round(value(good, qty) * GW.payMult);
}

function startWork(state, def) {
  state.greatWorks.current = { id: def.id, stage: 0, stageStart: state.day, delivered: {}, npcAcc: {}, playerValue: 0, totalValue: 0, started: state.day };
  log(state, `The town has begun a great work: the ${def.name.toLowerCase()}. Masons of rank ${GW.minRank} and up can deliver stone for it.`, 'good');
}

function finishStage(state, biz) {
  const gw = state.greatWorks;
  const cur = gw.current;
  const def = workDef(cur.id);
  const stage = def.stages[cur.stage];
  if (cur.stage + 1 < def.stages.length) {
    log(state, `${def.name}: the ${stage.name.toLowerCase()} stage is finished. Work moves on to the ${def.stages[cur.stage + 1].name.toLowerCase()}.`, 'good');
    cur.stage++;
    cur.stageStart = state.day;
    cur.delivered = {};
    cur.npcAcc = {};
    return;
  }
  const share = cur.totalValue ? cur.playerValue / cur.totalValue : 0;
  const bonus = Math.round(def.bonus * share);
  const credit = share >= GW.shareForCredit;
  gw.done.push({ id: def.id, day: state.day, share: Math.round(share * 100) });
  gw.current = null;
  gw.next = state.day + GW.gap;
  log(state, `The ${def.name.toLowerCase()} is finished! ${def.effect}.`, 'good');
  if (biz && bonus > 0) {
    addCoin(state, biz, bonus, 'Great works');
    log(state, `You delivered ${Math.round(share * 100)}% of the ${def.name.toLowerCase()} and receive ${bonus} coin of the bonus.`, 'good');
  }
  if (biz && credit) {
    biz.greatWorks = (biz.greatWorks || 0) + 1;
    changeRep(state, GW.repDone);
  }
}

// Daily: announce works, regional masons deliver, stages and works finish.
// `biz` is the player's mason (or null): it receives the bonus at the end.
export function greatWorksDaily(state, biz) {
  const gw = initGreatWorks(state);
  if (!gw.current) {
    if (state.day < gw.next) return;
    const def = GW.works.find((w) => !gw.done.some((d) => d.id === w.id));
    if (def) startWork(state, def);
    return;
  }
  const s = currentStage(state);
  for (const [g, need] of Object.entries(s.stage.needs)) {
    if (s.left[g] <= 0) continue;
    const acc = (s.cur.npcAcc[g] || 0) + need / (s.stage.days * GW.npcFinish);
    const n = Math.min(Math.floor(acc), s.left[g]);
    s.cur.npcAcc[g] = acc - Math.floor(acc);
    if (n > 0) {
      s.cur.delivered[g] = (s.cur.delivered[g] || 0) + n;
      s.cur.totalValue += value(g, n);
    }
  }
  if (Object.entries(s.stage.needs).every(([g, n]) => (s.cur.delivered[g] || 0) >= n)) finishStage(state, biz);
}

// How many of a good the player could hand over now.
export function canDeliver(state, biz, good) {
  const s = currentStage(state);
  if (!s || !(good in s.left)) return 0;
  const free = (biz.stock[good] || 0) - (commissionReserve(biz)[good] || 0);
  return Math.max(0, Math.min(free, s.left[good]));
}

export function deliverGreatWork(state, biz, good, qty) {
  const s = currentStage(state);
  if (!s) return { ok: false, reason: 'No great work is under way' };
  if ((biz.rank || 1) < GW.minRank) return { ok: false, reason: `Only masons of rank ${GW.minRank} and up can deliver` };
  if (!(good in s.left)) return { ok: false, reason: 'This stage does not need that' };
  const n = Math.min(Math.floor(qty), canDeliver(state, biz, good));
  if (n <= 0) return { ok: false, reason: s.left[good] <= 0 ? 'That need is already filled' : `No free ${GOODS[good].short} in storage` };
  biz.stock[good] -= n;
  state.market.goods[good].used += n;
  const pay = piecePay(good, n);
  addCoin(state, biz, pay, 'Great works');
  s.cur.delivered[good] = (s.cur.delivered[good] || 0) + n;
  s.cur.playerValue += value(good, n);
  s.cur.totalValue += value(good, n);
  log(state, `You delivered ${n} ${GOODS[good].short} to the ${s.def.name.toLowerCase()} for ${pay} coin.`, 'good');
  if (Object.entries(s.stage.needs).every(([g, need]) => (s.cur.delivered[g] || 0) >= need)) finishStage(state, biz);
  return { ok: true, n, pay };
}

function changeRep(state, d) {
  const before = repTier(state.player.reputation).name;
  state.player.reputation = clamp(state.player.reputation + d, 0, 100);
  const after = repTier(state.player.reputation).name;
  if (after !== before) log(state, `You are now known as ${after.toLowerCase()} in town.`, 'good');
}

function log(state, text, kind = 'info') {
  state.log.unshift({ day: state.day, text, kind });
  if (state.log.length > 80) state.log.length = 80;
}
