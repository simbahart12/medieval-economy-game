// The quarry: pit layers, stone grades, the mining crew, and stone contracts.
// Pure rules on the state object, like the rest of src/sim.
import { QUARRY, MASON, GOODS, CONFIG, CLAIMS, NPC_NAMES, goodName } from './data.js';
import { rngNext, rngInt, round1, clamp } from './rng.js';
import { addCoin, getCoin, freeSpace } from './accounts.js';
import { winchCount, pitCount, pitSlots } from './interior.js';

const GRADES = ['stone', 'goodstone', 'finestone'];

// ---------- Setup ----------

export function initQuarry(state, biz) {
  biz.quarry = {
    layer: 0, // deepest layer reached
    face: 0, // layer the crew is working
    left: QUARRY.layers.map((l) => l.stone),
    dig: null, // { target, done } while a shaft is being sunk
    tools: 100, // condition of picks and wedges
    supports: 100, // condition of the timber shoring
    water: 0, // floodwater in the deepest layer
  };
  biz.pay = 'fair';
  biz.restDay = false;
  biz.autoCare = false; // mend tools and shore the pit automatically
  biz.lastAle = -99;
  biz.crew = [];
  for (let i = 0; i < biz.workers; i++) biz.crew.push(newMiner(state, i === 0 ? QUARRY.levels[1].xp : 0));
}

// kind: 'miner' or 'mason'. Each kind has its own skill levels and names; pay and morale work the same.
export function newMiner(state, xp = null, kind = 'miner') {
  const levels = kind === 'mason' ? MASON.levels : QUARRY.levels;
  if (xp == null) xp = rngNext(state) < QUARRY.experiencedHireChance ? levels[1].xp + rngInt(state, 15) : 0;
  const used = new Set(state.businesses.flatMap((b) => (b.crew || []).map((c) => c.name)));
  const pool = (kind === 'mason' ? MASON.masonNames : QUARRY.minerNames).filter((n) => !used.has(n));
  const name = pool.length ? pool[rngInt(state, pool.length)] : `${NPC_NAMES[rngInt(state, NPC_NAMES.length)]} ${state.nextId}`;
  const w = { id: state.nextId++, name, xp, morale: QUARRY.startMorale, job: 'quarry', trainedDay: -99 };
  if (kind === 'mason') { w.kind = 'mason'; w.job = 'cut'; }
  return w;
}

export function crewKind(biz) {
  return biz.quarry ? 'miner' : 'mason';
}

export function levelsOf(worker) {
  return worker && worker.kind === 'mason' ? MASON.levels : QUARRY.levels;
}

// Keep the crew list in step with the worker count (hiring, firing, NPC staffing).
export function addWorker(state, biz) {
  biz.workers++;
  if (!biz.crew) return;
  const w = newMiner(state, null, crewKind(biz));
  // New hands go where there is room: the town pit first, then the claims.
  const site = biz.pit ? sitesOf(state, biz).find((x) => crewAt(biz, x.id) < siteCap(state, biz, x.id)) : null;
  if (site && site.id != null) w.site = site.id;
  biz.crew.push(w);
}

// ---------- Dig sites: the town pit and any claims outside town ----------

// The town pit is biz.quarry (site id null). A claim the business owns is a site too.
// Both have layer, face, left and dig; claims also have travel days and a richness bonus.
export function ownedClaims(state, biz) {
  return (state.claims || []).filter((c) => c.owner === biz.id);
}

export function sitesOf(state, biz) {
  return [{ id: null, site: biz.quarry, name: 'Town pit' }, ...ownedClaims(state, biz).map((c) => ({ id: c.id, site: c, name: c.name }))];
}

export function siteOf(state, biz, siteId) {
  if (siteId == null) return biz.quarry;
  return ownedClaims(state, biz).find((c) => c.id === siteId) || null;
}

export function siteCap(state, biz, siteId) {
  if (siteId == null) return biz.pit ? pitSlots(biz.pit) : biz.workers;
  const c = siteOf(state, biz, siteId);
  return c ? c.pits * CLAIMS.minersPerPit : 0;
}

export function crewAt(biz, siteId) {
  return (biz.crew || []).filter((w) => (w.site ?? null) === siteId).length;
}

// Move a miner to another site. They start quarrying there.
export function setSite(state, biz, workerId, siteId) {
  const w = biz.crew.find((c) => c.id === workerId);
  if (!w) return { ok: false, reason: 'No such worker' };
  siteId = siteId ?? null;
  if ((w.site ?? null) === siteId) return { ok: true };
  if (siteId != null && !siteOf(state, biz, siteId)) return { ok: false, reason: 'You do not own that claim' };
  if (crewAt(biz, siteId) >= siteCap(state, biz, siteId)) return { ok: false, reason: siteId == null ? 'The town pit is full' : 'That claim is full. Open another pit there.' };
  if (siteId == null) delete w.site;
  else w.site = siteId;
  w.job = 'quarry';
  return { ok: true };
}

// Stone from claims comes in by cart. Arrivals go into storage; what does not fit waits on the cart.
export function unloadCarts(state, biz, note) {
  if (!biz.carts || !biz.carts.length) return;
  let waiting = false;
  for (const cart of biz.carts) {
    if (cart.arrive > state.day) continue;
    for (const g of ['finestone', 'goodstone', 'stone']) {
      const n = Math.min(cart.goods[g] || 0, freeSpace(biz));
      if (n > 0) {
        biz.stock[g] = (biz.stock[g] || 0) + n;
        cart.goods[g] -= n;
        note(biz.report, true, g, n);
      }
      if (cart.goods[g] > 0) waiting = true;
    }
  }
  biz.carts = biz.carts.filter((c) => GRADES.some((g) => c.goods[g] > 0));
  if (waiting) biz.report.note = 'Storage full: carts from the claims are waiting to unload';
}

export function onTheRoad(biz) {
  const out = { stone: 0, goodstone: 0, finestone: 0 };
  for (const c of biz.carts || []) for (const g of GRADES) out[g] += c.goods[g] || 0;
  return out;
}

function shipFrom(state, biz, claim, made) {
  const total = GRADES.reduce((a, g) => a + made[g], 0);
  if (total <= 0) return;
  biz.carts = biz.carts || [];
  biz.carts.push({ arrive: state.day + claim.travel, from: claim.id, goods: { ...made } });
  addCoin(state, biz, -CLAIMS.haulPerDay * claim.travel, `Carting from ${claim.name}`);
}

export function removeWorker(biz, workerId = null) {
  if (biz.workers <= 0) return null;
  biz.workers--;
  if (!biz.crew || !biz.crew.length) return null;
  let i = biz.crew.findIndex((c) => c.id === workerId);
  if (i < 0) {
    // Let go the least experienced by default.
    i = 0;
    biz.crew.forEach((c, j) => { if (c.xp < biz.crew[i].xp) i = j; });
  }
  return biz.crew.splice(i, 1)[0];
}

// ---------- Crew ----------

export function levelOf(xp, levels = QUARRY.levels) {
  let lv = 0;
  levels.forEach((l, i) => { if (xp >= l.xp) lv = i; });
  return lv;
}

export function levelInfo(worker) {
  const levels = levelsOf(worker);
  const lv = levelOf(worker.xp, levels);
  const next = levels[lv + 1];
  return { lv, ...levels[lv], toNext: next ? next.xp - worker.xp : null };
}

export function moraleMult(m) {
  return QUARRY.moraleMin + (QUARRY.moraleMax - QUARRY.moraleMin) * (m / 100);
}

export function moraleWord(m) {
  if (m >= 80) return 'Cheerful';
  if (m >= 60) return 'Content';
  if (m >= 40) return 'Grumbling';
  if (m >= 25) return 'Unhappy';
  return 'Ready to quit';
}

export function dailyWage(biz) {
  if (!biz.crew) return biz.workers * CONFIG.wagePerDay;
  // Masons ask for more as they get better.
  if (!biz.quarry) return biz.crew.reduce((a, w) => a + QUARRY.pay[biz.pay].wage + MASON.wageByLevel[levelInfo(w).lv], 0);
  return biz.workers * QUARRY.pay[biz.pay].wage;
}

export function moraleTarget(biz, worker) {
  let t = QUARRY.pay[biz.pay].morale;
  if (biz.restDay) t += QUARRY.restDayMorale;
  if (worker.job === 'dig') t += QUARRY.digMorale;
  // Skilled masons expect good pay; below it they grumble (and get poached).
  if (worker.kind === 'mason' && biz.pay !== 'good') t -= MASON.underpaidMorale * levelInfo(worker).lv;
  if (biz.quarry && biz.season) t += QUARRY.seasons[biz.season].morale;
  return clamp(t, 0, 100);
}

function workerOutput(worker) {
  return levelInfo(worker).yield * moraleMult(worker.morale);
}

// ---------- Seasons, tools, shoring and water ----------

export function seasonOf(state) {
  return CONFIG.seasons[Math.floor((state.day - 1) / CONFIG.daysPerSeason) % CONFIG.seasons.length];
}

export function season(state) {
  return QUARRY.seasons[seasonOf(state)];
}

export function toolMult(q) {
  const T = QUARRY.tools;
  if (q.tools >= T.blunt) return 1;
  return T.minMult + (1 - T.minMult) * (q.tools / T.blunt);
}

// Floodwater only slows work in the deepest layer once you have dug below the surface.
export function waterMult(q, face = q.face) {
  if (q.layer === 0 || face !== q.layer) return 1;
  return 1 - Math.min(0.9, q.water / 100);
}

export function caveChance(q) {
  const S = QUARRY.supports;
  const weak = 1 - q.supports / 100;
  return (q.layer + 1) * S.caveRisk * weak * weak;
}

export function mendQuote(q) {
  const pts = Math.max(0, Math.round(100 - q.tools));
  return { pts, coin: Math.round(pts * QUARRY.tools.mendCoinPerPoint), plank: Math.ceil(pts / QUARRY.tools.mendPlankPer) };
}

export function shoreQuote(q) {
  const pts = Math.max(0, Math.round(100 - q.supports));
  return { pts, log: Math.ceil(pts / QUARRY.supports.logPer) };
}

function working(w) {
  return !w.hurt;
}

// ---------- The pit ----------

export function winchMult(biz) {
  return 1 + winchCount(biz) * QUARRY.winchBonus;
}

// Richer claims turn a share of rough stone into better grades.
export function layerMix(site, i) {
  const [r, g, f] = QUARRY.layers[i].mix;
  const shift = r * (site.bonus || 0);
  return [r - shift, g + shift * 0.6, f + shift * 0.4];
}

export function faceInfo(biz, site = biz.quarry) {
  const layer = QUARRY.layers[site.face];
  const exhausted = site.left[site.face] <= 0;
  return { layer, exhausted, left: Math.max(0, Math.round(site.left[site.face])), mix: exhausted ? [1, 0, 0] : layerMix(site, site.face) };
}

// Grade mix for one worker: skill turns some rough stone into better finds.
function workerMix(biz, worker, site = biz.quarry) {
  const info = faceInfo(biz, site);
  if (info.exhausted) return [1, 0, 0];
  const [r, g, f] = info.mix;
  const shift = r * Math.min(0.6, levelInfo(worker).eye + pitCount(biz, 'sorter', QUARRY.maxSorters) * QUARRY.sorterEye);
  return [r - shift, g + shift * 0.7, f + shift * 0.3];
}

// Expected stone today from one site, per grade (before storage limits).
// siteId null = the town pit; 'all' = every site added up.
export function quarryForecast(state, biz, siteId = null) {
  const out = { stone: 0, goodstone: 0, finestone: 0 };
  if (siteId === 'all') {
    for (const x of sitesOf(state, biz)) {
      const f = quarryForecast(state, biz, x.id);
      for (const g of GRADES) out[g] += f[g];
    }
    return out;
  }
  const q = biz.quarry;
  const site = siteOf(state, biz, siteId);
  if (!site) return out;
  const info = faceInfo(biz, site);
  const home = siteId == null;
  const base = QUARRY.digRate * info.layer.yield * (info.exhausted ? QUARRY.scrapYield : 1) * (home ? winchMult(biz) : 1) * waterMult(site)
    * toolMult(q) * season(state).output;
  for (const w of biz.crew) {
    if (w.job !== 'quarry' || !working(w) || (w.site ?? null) !== siteId) continue;
    const n = base * workerOutput(w);
    const mix = workerMix(biz, w, site);
    GRADES.forEach((g, i) => { out[g] += n * mix[i]; });
  }
  return out;
}

// NPC owners work their claims with hired hands we do not track one by one.
function npcClaimOutput(state, claim) {
  const out = { stone: 0, goodstone: 0, finestone: 0 };
  if (claim.left[claim.face] <= 0 && claim.layer < QUARRY.layers.length - 1) {
    claim.layer++;
    claim.face = claim.layer;
  }
  const info = faceInfo(null, claim);
  const n = claim.pits * CLAIMS.minersPerPit * QUARRY.digRate * CLAIMS.npcRate * info.layer.yield
    * (info.exhausted ? QUARRY.scrapYield : 1) * season(state).output;
  info.mix.forEach((m, i) => { out[GRADES[i]] = n * m; });
  return out;
}

export function isRestDay(state, biz) {
  return biz.restDay && (state.day - 1) % CONFIG.daysPerWeek === CONFIG.daysPerWeek - 1;
}

export function runQuarry(state, biz, note) {
  const q = biz.quarry;
  const rep = biz.report;
  unloadCarts(state, biz, note);
  if (isRestDay(state, biz)) {
    rep.note = 'Rest day: the crew is off';
  } else {
    for (const { id, site, name } of sitesOf(state, biz)) {
      const home = id == null;
      // A claim counts as worked on any day someone digs there (NPC claims always are).
      if (!home && (biz.owner !== 'player' || crewAt(biz, id) > 0)) site.worked = (site.worked || 0) + 1;
      // Quarrying
      const fc = biz.owner !== 'player' && !home ? npcClaimOutput(state, site) : quarryForecast(state, biz, id);
      // Resources are whole numbers: round to nearest, .5 rounds up.
      const made = {};
      for (const g of GRADES) made[g] = Math.round(fc[g]);
      let lost = 0;
      if (home) {
        // Storage: keep the most valuable stone first.
        let space = freeSpace(biz);
        for (const g of ['finestone', 'goodstone', 'stone']) {
          const keep = Math.min(made[g], space);
          lost += made[g] - keep;
          space -= keep;
          if (keep > 0) {
            biz.stock[g] = (biz.stock[g] || 0) + keep;
            note(rep, true, g, keep);
          }
        }
        if (lost > 0) rep.note = 'Storage full: some stone was left in the pit';
      } else shipFrom(state, biz, site, made);
      const total = GRADES.reduce((a, g) => a + made[g], 0) - lost;
      const wasEmpty = site.left[site.face] <= 0;
      site.left[site.face] = Math.max(0, site.left[site.face] - total);
      if (!wasEmpty && site.left[site.face] <= 0 && biz.owner === 'player') {
        addLog(state, `${home ? 'The' : `At ${name}, the`} ${QUARRY.layers[site.face].name.toLowerCase()} is worked out. Only scraps of rough stone are left there. Dig deeper or switch faces.`, 'bad');
      }

      // Sinking the shaft
      if (site.dig) {
        let work = 0;
        // The shaft goes down from the deepest layer, so water there slows it too.
        const mult = (home ? winchMult(biz) : 1) * waterMult(site, site.layer) * toolMult(q) * season(state).dig;
        for (const w of biz.crew) if (w.job === 'dig' && working(w) && (w.site ?? null) === id) work += workerOutput(w) * mult;
        site.dig.done = round1(site.dig.done + work);
        const need = QUARRY.layers[site.dig.target].digWork;
        if (site.dig.done >= need) {
          site.layer = site.dig.target;
          site.face = site.layer;
          site.dig = null;
          for (const w of biz.crew) if ((w.site ?? null) === id) w.job = 'quarry';
          if (biz.owner === 'player') addLog(state, `Your crew${home ? '' : ` at ${name}`} broke through to the ${QUARRY.layers[site.layer].name.toLowerCase()}. Better stone, but slower hauling.`, 'good');
        }
      }
    }
    // Experience
    const hasMaster = biz.crew.some((w) => levelOf(w.xp) >= QUARRY.levels.length - 1);
    for (const w of biz.crew) {
      if (!working(w)) continue;
      const before = levelOf(w.xp);
      w.xp = round1(w.xp + (hasMaster && before < 2 ? QUARRY.mentorXp : 1));
      const after = levelOf(w.xp);
      if (after > before && biz.owner === 'player') addLog(state, `${w.name} is now a ${QUARRY.levels[after].name.toLowerCase()} miner.`, 'good');
    }
  }
  pitWear(state, biz);
  // Morale drifts toward what the pay and conditions deserve.
  biz.season = seasonOf(state);
  for (const w of biz.crew) {
    const t = moraleTarget(biz, w);
    w.morale = round1(clamp(w.morale + (t - w.morale) * QUARRY.moraleDrift, 0, 100));
  }
  crewLeaves(state, biz);
}

export function pumpsAt(biz, siteId, site) {
  return siteId == null ? pitCount(biz, 'pump', QUARRY.water.maxPumps) : Math.min(QUARRY.water.maxPumps, site.pumps || 0);
}

// Each day: tools wear, and at every site the shoring rots, water rises or drains, and the walls may come down.
function pitWear(state, biz) {
  const q = biz.quarry;
  const S = QUARRY.supports;
  const sea = season(state);
  const rest = isRestDay(state, biz);
  // NPC owners keep their quarries and claims in order as part of their running costs.
  if (biz.owner !== 'player') {
    for (const { site } of sitesOf(state, biz)) Object.assign(site, { supports: 100, water: 0 });
    q.tools = 100;
    return;
  }
  for (const w of biz.crew) if (w.hurt) w.hurt--;
  if (!rest) {
    const miners = biz.crew.filter(working).length;
    q.tools = round1(Math.max(0, q.tools - miners * QUARRY.tools.wearPerMiner));
  }
  if (q.tools < QUARRY.tools.blunt && q.tools + biz.crew.length * QUARRY.tools.wearPerMiner >= QUARRY.tools.blunt) {
    addLog(state, 'Your crew\'s tools are getting blunt. Mend them to keep output up.', 'warn');
  }
  for (const { id, site, name } of sitesOf(state, biz)) {
    const where = id == null ? '' : ` at ${name}`;
    site.supports = round1(Math.max(0, (site.supports ?? 100) - (S.wearBase + site.layer * S.wearPerLayer)));
    if (site.layer > 0) {
      const pumped = pumpsAt(biz, id, site) * QUARRY.water.pumpRate;
      const before = site.water || 0;
      site.water = round1(clamp(before + sea.water - pumped, 0, 100));
      if (before < 50 && site.water >= 50) addLog(state, `Water is rising in the ${QUARRY.layers[site.layer].name.toLowerCase()}${where}. Work there is slowing. A pump would drain it.`, 'bad');
    } else site.water = 0;
    // Cave-in.
    const here = biz.crew.filter((w) => (w.site ?? null) === id);
    if (!rest && here.length && rngNext(state) < caveChance(site)) {
      const fit = here.filter(working);
      const w = fit.length ? fit[rngInt(state, fit.length)] : null;
      const [lo, hi] = S.hurtDays;
      if (w) w.hurt = lo + rngInt(state, hi - lo + 1);
      for (const c of biz.crew) c.morale = clamp(c.morale + S.caveMorale, 0, 100);
      site.supports = Math.min(100, site.supports + 20); // the fallen section is propped back up
      addLog(state, `Cave-in${where}! Part of the pit wall came down${w ? `. ${w.name} is hurt and off work for ${w.hurt} days` : ''}. The crew is shaken. Keep the shoring in repair.`, 'bad');
    }
  }
}

export function mendTools(state, biz) {
  const m = mendQuote(biz.quarry);
  if (!m.pts) return { ok: false, reason: 'The tools are in good shape' };
  if (getCoin(state, biz) < m.coin) return { ok: false, reason: `Needs ${m.coin} coin` };
  const planks = Math.min(biz.stock.plank || 0, m.plank);
  const buy = m.plank - planks;
  const plankCost = buy * state.market.goods.plank.price;
  if (buy && state.market.goods.plank.stock < buy) return { ok: false, reason: 'The market is short of planks for handles' };
  if (getCoin(state, biz) < m.coin + plankCost) return { ok: false, reason: `Needs ${m.coin + plankCost} coin` };
  biz.stock.plank = (biz.stock.plank || 0) - planks;
  if (buy) {
    state.market.goods.plank.stock -= buy;
    state.market.goods.plank.bought += buy;
  }
  addCoin(state, biz, -(m.coin + plankCost), 'Mending tools');
  biz.quarry.tools = 100;
  return { ok: true, cost: m.coin + plankCost };
}

export function shorePit(state, biz, siteId = null) {
  const site = siteOf(state, biz, siteId);
  if (!site) return { ok: false, reason: 'You do not own that claim' };
  const s = shoreQuote(site);
  if (!s.pts) return { ok: false, reason: 'The shoring is sound' };
  const have = Math.min(biz.stock.log || 0, s.log);
  const buy = s.log - have;
  const m = state.market.goods.log;
  if (buy && m.stock < buy) return { ok: false, reason: 'The market is short of logs' };
  const cost = buy * m.price;
  if (getCoin(state, biz) < cost) return { ok: false, reason: `Needs ${cost} coin for logs` };
  biz.stock.log = (biz.stock.log || 0) - have;
  if (buy) {
    m.stock -= buy;
    m.bought += buy;
    addCoin(state, biz, -cost, 'Timber for shoring');
  }
  site.supports = 100;
  return { ok: true, cost };
}

// Claims have no floor plan, so a pump there is bought straight out: materials from stock first, the rest from the market.
export function buyClaimPump(state, biz, siteId, cost) {
  const site = siteOf(state, biz, siteId);
  if (!site || siteId == null) return { ok: false, reason: 'You do not own that claim' };
  if ((site.pumps || 0) >= QUARRY.water.maxPumps) return { ok: false, reason: `${QUARRY.water.maxPumps} pumps at most` };
  let coin = 0;
  const buys = {};
  for (const [g, n] of Object.entries(cost)) {
    const b = n - Math.min(biz.stock[g] || 0, n);
    if (b && state.market.goods[g].stock < b) return { ok: false, reason: `The market is short of ${goodName(g)}` };
    buys[g] = b;
    coin += b * state.market.goods[g].price;
  }
  if (getCoin(state, biz) < coin) return { ok: false, reason: `Needs ${coin} coin` };
  for (const [g, n] of Object.entries(cost)) {
    biz.stock[g] = (biz.stock[g] || 0) - (n - buys[g]);
    if (buys[g]) {
      state.market.goods[g].stock -= buys[g];
      state.market.goods[g].bought += buys[g];
    }
  }
  if (coin) addCoin(state, biz, -coin, `Pump at ${site.name}`);
  site.pumps = (site.pumps || 0) + 1;
  return { ok: true, cost: coin };
}

// With upkeep on, the owner mends and shores as soon as things slip.
export function autoUpkeep(state, biz) {
  if (!biz.autoCare || !biz.quarry) return;
  if (biz.quarry.tools < QUARRY.tools.blunt + 10) mendTools(state, biz);
  for (const { id, site } of sitesOf(state, biz)) if (site.supports < 70) shorePit(state, biz, id);
}

export function crewLeaves(state, biz) {
  const weekEnd = state.day % CONFIG.daysPerWeek === 0;
  for (const w of [...biz.crew]) {
    let why = null;
    if (w.morale < QUARRY.quitBelow && rngNext(state) < QUARRY.quitChance) why = 'quit, fed up with the work';
    else if (weekEnd && levelInfo(w).lv >= 2 && w.morale < QUARRY.poachBelow && rngNext(state) < QUARRY.poachChance) {
      why = `was lured away by a ${w.kind === 'mason' ? 'mason yard' : 'quarry'} in the next valley`;
    }
    if (why) {
      removeWorker(biz, w.id);
      if (biz.owner === 'player') addLog(state, `${w.name} (${levelInfo(w).name.toLowerCase()}) ${why}.`, 'bad');
    }
  }
}

// NPC quarries keep going: when their face runs dry they move down for free.
export function npcQuarry(biz) {
  const q = biz.quarry;
  if (q.left[q.face] <= 0 && q.layer < QUARRY.layers.length - 1) {
    q.layer++;
    q.face = q.layer;
  }
}

// ---------- Player actions on the quarry ----------

export function startDig(state, biz, siteId = null) {
  const q = siteOf(state, biz, siteId);
  if (!q) return { ok: false, reason: 'You do not own that claim' };
  if (q.dig) return { ok: false, reason: 'Already digging' };
  const target = q.layer + 1;
  const layer = QUARRY.layers[target];
  if (!layer) return { ok: false, reason: 'You have reached the bottom of the pit' };
  if (getCoin(state, biz) < layer.digCost) return { ok: false, reason: `Needs ${layer.digCost} coin for timber, rope and tools` };
  addCoin(state, biz, -layer.digCost, 'Digging deeper');
  q.dig = { target, done: 0 };
  return { ok: true };
}

export function setFace(state, biz, face, siteId = null) {
  const q = siteOf(state, biz, siteId);
  if (!q) return { ok: false, reason: 'You do not own that claim' };
  if (face < 0 || face > q.layer) return { ok: false, reason: 'You have not dug down that far' };
  q.face = face;
  return { ok: true };
}

export function setJob(state, biz, workerId, job) {
  const w = biz.crew.find((c) => c.id === workerId);
  if (!w) return { ok: false, reason: 'No such worker' };
  const site = siteOf(state, biz, w.site ?? null);
  if (job === 'dig' && !(site && site.dig)) return { ok: false, reason: 'Start digging deeper first' };
  w.job = job === 'dig' ? 'dig' : 'quarry';
  return { ok: true };
}

export function setPay(biz, level) {
  if (!QUARRY.pay[level]) return { ok: false };
  biz.pay = level;
  return { ok: true };
}

export function standAle(state, biz) {
  const wait = QUARRY.aleEveryDays - (state.day - biz.lastAle);
  if (wait > 0) return { ok: false, reason: `The crew had ale recently. Try again in ${wait} day${wait === 1 ? '' : 's'}.` };
  if (!biz.workers) return { ok: false, reason: 'Nobody to drink it' };
  const cost = biz.workers * QUARRY.aleCost;
  if (getCoin(state, biz) < cost) return { ok: false, reason: `Needs ${cost} coin` };
  addCoin(state, biz, -cost, 'Ale for the crew');
  biz.lastAle = state.day;
  for (const w of biz.crew) w.morale = Math.min(100, w.morale + QUARRY.aleMorale);
  return { ok: true, cost };
}

export function trainWorker(state, biz, workerId) {
  const w = biz.crew.find((c) => c.id === workerId);
  if (!w) return { ok: false, reason: 'No such worker' };
  if (levelInfo(w).toNext == null) return { ok: false, reason: `${w.name} is already a master` };
  const wait = CONFIG.daysPerWeek - (state.day - w.trainedDay);
  if (wait > 0) return { ok: false, reason: `${w.name} trained recently. Again in ${wait} day${wait === 1 ? '' : 's'}.` };
  if (getCoin(state, biz) < QUARRY.trainCost) return { ok: false, reason: `Training costs ${QUARRY.trainCost} coin` };
  addCoin(state, biz, -QUARRY.trainCost, 'Training');
  w.trainedDay = state.day;
  w.xp += QUARRY.trainXp;
  return { ok: true };
}

// ---------- Contracts ----------

export function repTier(rep) {
  let t = QUARRY.repTiers[0];
  for (const x of QUARRY.repTiers) if (rep >= x.min) t = x;
  return t;
}

// Two kinds of stone job:
//  - a buy order (kind 'order', also old saves with no kind): one lump of stone by a deadline;
//  - a contract (kind 'contract'): a set amount every week for 2 or 4 seasons, paid weekly.
export const isContract = (c) => c.kind === 'contract';

// What still has to be handed over: the rest of an order, or the rest of this week's share.
export function jobNeed(c) {
  return isContract(c) ? Math.max(0, c.perWeek - c.weekDelivered) : Math.max(0, c.qty - c.delivered);
}

export function contractReserve(state) {
  const need = {};
  for (const c of state.contracts || []) {
    if (c.status === 'active') need[c.good] = (need[c.good] || 0) + jobNeed(c);
  }
  return need;
}

function pickClient(state, goodsFilter = null) {
  const rep = state.player.reputation;
  const clients = QUARRY.clients.filter((c) => rep >= (c.minRep || 0));
  const cl = clients[rngInt(state, clients.length)];
  const good = cl.goods[rngInt(state, cl.goods.length)];
  return { cl, good, rep };
}

function offerOrder(state) {
  const { cl, good, rep } = pickClient(state);
  const [lo, hi] = QUARRY.contractQty[good];
  const scale = 1 + rep / 100;
  const qty = Math.round((lo + rngInt(state, hi - lo + 1)) * scale);
  const days = QUARRY.contractDays[0] + rngInt(state, QUARRY.contractDays[1] - QUARRY.contractDays[0] + 1);
  const premium = QUARRY.contractPremium + rep / QUARRY.repPremiumDiv;
  const pay = Math.round(qty * GOODS[good].base * premium);
  const c = {
    id: state.nextId++, kind: 'order', client: cl.name, note: cl.note, good, qty, delivered: 0,
    days, pay, posted: state.day, due: null, status: 'offer',
  };
  state.contracts.push(c);
  return c;
}

function offerSupply(state) {
  const { cl, good, rep } = pickClient(state);
  const [lo, hi] = QUARRY.supplyQty[good];
  const perWeek = Math.round((lo + rngInt(state, hi - lo + 1)) * (1 + rep / 100));
  const seasons = QUARRY.supplySeasons[rngInt(state, QUARRY.supplySeasons.length)];
  const weeks = Math.round((seasons * CONFIG.daysPerSeason) / CONFIG.daysPerWeek);
  const premium = QUARRY.supplyPremium + rep / QUARRY.repPremiumDiv;
  const payWeek = Math.round(perWeek * GOODS[good].base * premium);
  const c = {
    id: state.nextId++, kind: 'contract', client: cl.name, note: cl.note, good, perWeek, seasons, weeks,
    week: 0, weekDelivered: 0, missed: 0, payWeek, qty: perWeek * weeks, delivered: 0, pay: payWeek * weeks,
    posted: state.day, due: null, nextCheck: null, status: 'offer',
  };
  state.contracts.push(c);
  return c;
}

export function jobSummary(c) {
  return isContract(c)
    ? `${c.client} wants ${c.perWeek} ${goodName(c.good)} every week for ${c.seasons} seasons, paying ${c.payWeek} coin a week.`
    : `${c.client} wants ${c.qty} ${goodName(c.good)} for ${c.note}. Pays ${c.pay} coin.`;
}

// Hand stone over to one job, as much as it still needs.
export function deliverTo(miner, c) {
  const n = Math.min(miner.stock[c.good] || 0, jobNeed(c));
  if (n <= 0) return 0;
  miner.stock[c.good] -= n;
  c.delivered += n;
  if (isContract(c)) c.weekDelivered += n;
  return n;
}

// The end of a contract week: pay for what came, or count a missed week.
function settleWeek(state, miner, c) {
  const S = QUARRY.supply;
  if (c.weekDelivered >= c.perWeek) {
    addCoin(state, miner, c.payWeek, 'Contract (weekly)');
  } else {
    const part = Math.round((c.payWeek * c.weekDelivered / c.perWeek) * QUARRY.failPayShare);
    if (part > 0) addCoin(state, miner, part, 'Contract (short week)');
    c.missed++;
    changeRep(state, -S.missRep);
    addLog(state, `Short week: ${c.client} got ${c.weekDelivered} of ${c.perWeek} ${goodName(c.good)}${part ? ` and paid only ${part}` : ' and paid nothing'}. Reputation −${S.missRep}.`, 'bad');
  }
  c.week++;
  c.weekDelivered = 0;
  c.nextCheck += CONFIG.daysPerWeek;
  if (c.missed > Math.floor(c.weeks * S.cancelShare)) {
    c.status = 'failed';
    c.closed = state.day;
    changeRep(state, -QUARRY.repLoss);
    addLog(state, `${c.client} cancelled your contract after too many short weeks. Reputation −${QUARRY.repLoss}.`, 'bad');
  } else if (c.week >= c.weeks) {
    c.status = 'done';
    c.closed = state.day;
    const gain = QUARRY.repGain + c.seasons * S.repPerSeason - c.missed;
    changeRep(state, Math.max(1, gain));
    addLog(state, `Contract complete: ${c.weeks} weeks of ${goodName(c.good)} for ${c.client}. Reputation +${Math.max(1, gain)}.`, 'good');
  }
}

export function contractsDaily(state, miner) {
  const list = state.contracts;
  // Offers go stale.
  for (const c of list) {
    if (c.status === 'offer' && state.day - c.posted >= QUARRY.offerDays) c.status = 'expired';
  }
  // Deliver from stock, oldest job first.
  if (miner) for (const c of list) {
    if (c.status !== 'active') continue;
    deliverTo(miner, c);
    if (!isContract(c) && c.delivered >= c.qty) finishContract(state, miner, c);
  }
  // Deadlines and contract weeks.
  for (const c of list) {
    if (c.status !== 'active') continue;
    if (isContract(c)) { if (state.day >= c.nextCheck) settleWeek(state, miner, c); }
    else if (state.day >= c.due) failContract(state, miner, c);
  }
  // New offers: buy orders and contracts take turns at random.
  const offers = list.filter((c) => c.status === 'offer').length;
  if (offers < QUARRY.maxOffers && state.day % QUARRY.offerEvery === 0) {
    const c = rngNext(state) < QUARRY.supplyChance ? offerSupply(state) : offerOrder(state);
    addLog(state, `New ${isContract(c) ? 'contract' : 'buy order'}: ${jobSummary(c)}`, 'offer');
  }
  // Keep the list short.
  state.contracts = list.filter((c) => ['offer', 'active'].includes(c.status) || state.day - (c.closed ?? c.posted) < 10);
}

export function finishContract(state, miner, c) {
  c.status = 'done';
  c.closed = state.day;
  addCoin(state, miner, c.pay, 'Buy order paid');
  const gain = QUARRY.repGain + Math.floor(c.qty * GOODS[c.good].base / 100);
  changeRep(state, gain);
  addLog(state, `Buy order done: ${c.client} paid ${c.pay} coin for the ${goodName(c.good)}. Reputation +${gain}.`, 'good');
}

function failContract(state, miner, c) {
  c.status = 'failed';
  c.closed = state.day;
  const partial = Math.round((c.pay * c.delivered / c.qty) * QUARRY.failPayShare);
  if (partial > 0 && miner) addCoin(state, miner, partial, 'Buy order (part paid)');
  changeRep(state, -QUARRY.repLoss);
  addLog(state, `Missed deadline: ${c.client} got ${c.delivered} of ${c.qty} ${goodName(c.good)}${partial ? ` and paid only ${partial} coin` : ''}. Reputation −${QUARRY.repLoss}.`, 'bad');
}

function changeRep(state, d) {
  const before = repTier(state.player.reputation).name;
  state.player.reputation = clamp(state.player.reputation + d, 0, 100);
  const after = repTier(state.player.reputation).name;
  if (after !== before) addLog(state, `Your quarry is now known as ${after.toLowerCase()} in town.`, d > 0 ? 'good' : 'bad');
}

export function acceptContract(state, contractId) {
  const c = state.contracts.find((x) => x.id === contractId);
  if (!c || c.status !== 'offer') return { ok: false, reason: 'That offer is gone' };
  const active = state.contracts.filter((x) => x.status === 'active').length;
  if (active >= QUARRY.maxActive) return { ok: false, reason: `You can only juggle ${QUARRY.maxActive} jobs at once` };
  c.status = 'active';
  if (isContract(c)) c.nextCheck = state.day + CONFIG.daysPerWeek - 1; // settled at the end of the 7th working day
  else c.due = state.day + c.days;
  return { ok: true };
}

export function declineContract(state, contractId) {
  const c = state.contracts.find((x) => x.id === contractId);
  if (!c || c.status !== 'offer') return { ok: false, reason: 'That offer is gone' };
  c.status = 'expired';
  c.closed = state.day;
  return { ok: true };
}

// The log lives in construction.js, which imports business.js; a local copy avoids an import loop.
function addLog(state, text, kind = 'info') {
  state.log.unshift({ day: state.day, text, kind });
  if (state.log.length > 80) state.log.length = 80;
}
