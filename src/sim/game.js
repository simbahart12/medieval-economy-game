// The game: setup, the daily turn, and every action the player can take.
// The UI only calls functions in this file and reads the state object.
// The state is plain JSON, which is also the save file format.
import {
  TRADES, TRADE_ORDER, BUILDING_TYPES, INTERIOR_ITEMS, INTERIOR_ORDER, QUARRY_FLOOR_ORDER, PIT_ORDER, YARD_ORDER, EXPANSION, CUSTOMERS, LAYOUT,
  GOODS, GOOD_ORDER, CONFIG, RECIPES, QUARRY, CLAIMS, RANKS, MASON, MASON_FLOOR_ORDER, PRODUCTS, GRADES, productId, goodName,
} from './data.js';
import { rngNext } from './rng.js';
import { createMarket, updatePrices, marketBuy, marketSell, marketConsume, sellPrice, buyPrice } from './market.js';
import { housing, updateRadius, canPlaceBuilding, validPlots } from './town.js';
import { addCoin, getCoin, freeSpace, workerSlots, laborPool, storageUsed, storageCap } from './accounts.js';
import { canPlaceItem, itemSize, interiorStats, gridFor, findItem, pitSlots, winchCount, pitCount, defaultPit, defaultYard, autoPlace, shopLayout, pickDoorY, doorCell } from './interior.js';
import {
  createBusiness, runProduction, autoBuyInputs, sellOutputs, canHire,
  npcPrepare, npcWeeklyReview, laborCapacity, planLabor, serveCustomers, hasShop, customersExpected,
} from './business.js';
import {
  addBuilding, postOrder, acceptOrder, builderProjects, builderAutoBuy, runBuilder,
  expireOrders, addLog, activeOrders, getBuilding, orderPayment, orderSpec, postExpansion, expansionSpec, pendingExpansion,
} from './construction.js';
import * as Q from './quarry.js';
import * as C from './claims.js';
import * as R from './ranks.js';
import * as M from './mason.js';
import * as CM from './commissions.js';
import * as GW from './greatworks.js';
import { GREAT_WORKS as GW_DATA } from './data.js';
import { netWorth } from './ranks.js';

export const SAVE_VERSION = 15;

const START_LAYOUT = [
  { trade: 'lumber', type: 'lumbercamp', x: 10, y: 13 },
  { trade: 'woodworker', type: 'workshop', x: 11, y: 11 },
  { trade: 'miner', type: 'quarry', x: 16, y: 13 },
  { trade: 'stoneworker', type: 'workshop', x: 16, y: 16 },
  { trade: 'builder', type: 'workshop', x: 13, y: 16 },
];
const START_HOMES = [{ x: 13, y: 10 }, { x: 14, y: 11 }, { x: 10, y: 10 }, { x: 17, y: 17 }];

export function newGame({ trade, seed = Date.now() % 1e9 }) {
  if (!TRADES[trade]) throw new Error(`Unknown role ${trade}`);
  const state = {
    version: SAVE_VERSION,
    seed,
    rngSeed: seed | 0,
    day: 1,
    nextId: 1,
    player: { coin: CONFIG.startCoin, trade, debtDays: 0, gameOver: null, seasonStartWorth: 0, reputation: QUARRY.startRep },
    market: createMarket(),
    town: { radius: CONFIG.startRadius, population: CONFIG.startPopulation, lastWorkshopOrder: 0 },
    buildings: [],
    businesses: [],
    orders: [],
    contracts: [],
    claims: C.makeClaims(),
    greatWorks: { current: null, next: GW_DATA.firstDay, done: [] },
    log: [],
    stats: { built: 0, builtAtSeasonStart: 0 },
  };
  addBuilding(state, 'market', 13, 13);
  for (const s of START_LAYOUT) {
    const b = addBuilding(state, s.type, s.x, s.y);
    createBusiness(state, { trade: s.trade, owner: s.trade === trade ? 'player' : 'npc', building: b });
  }
  for (const h of START_HOMES) addBuilding(state, 'cottage', h.x, h.y);
  postOrder(state, { type: 'cottage', client: 'town', note: 'A family wants a home' });
  state.player.seasonStartWorth = netWorth(state);
  addLog(state, `You run the ${TRADES[trade].site.toLowerCase()}. ${TRADES[trade].blurb}`, 'good');
  return state;
}

export function playerBusinesses(state) {
  return state.businesses.filter((b) => b.owner === 'player');
}

export function getBusiness(state, id) {
  return state.businesses.find((b) => b.id === id) || null;
}


export function dateInfo(state) {
  const d = state.day - 1;
  const seasonIdx = Math.floor(d / CONFIG.daysPerSeason);
  return {
    day: state.day,
    season: CONFIG.seasons[seasonIdx % CONFIG.seasons.length],
    year: Math.floor(seasonIdx / CONFIG.seasons.length) + 1,
    dayOfSeason: (d % CONFIG.daysPerSeason) + 1,
    weekday: (d % CONFIG.daysPerWeek) + 1,
    daysToWages: CONFIG.daysPerWeek - (d % CONFIG.daysPerWeek),
  };
}

// ---------- The daily turn ----------

export function endDay(state) {
  if (state.player.gameOver) return state;
  const businesses = [...state.businesses];
  for (const b of businesses) {
    b.report = { made: {}, used: {}, note: '' };
  }

  // 1. NPC owners plan: staff, buy inputs, take building orders.
  for (const b of businesses) {
    if (b.owner !== 'npc') continue;
    npcPrepare(state, b);
    if (TRADES[b.trade].kind === 'build') npcTakeOrders(state, b);
  }
  // 2. Player auto-buying, if switched on.
  for (const b of businesses) {
    if (b.owner !== 'player' || !b.autoBuy) continue;
    if (TRADES[b.trade].kind === 'craft') autoBuyInputs(state, b);
    if (TRADES[b.trade].kind === 'build') builderAutoBuy(state, b);
  }
  // Quarry upkeep, if the owner has it switched on.
  for (const b of businesses) if (b.owner === 'player' && b.quarry) Q.autoUpkeep(state, b);
  // 3. Work happens.
  for (const b of businesses) {
    if (TRADES[b.trade].kind === 'build') runBuilder(state, b);
    else runProduction(state, b);
    if (b.report.broke) b.report.note = b.report.broke;
  }
  // 4. Contract deliveries (player quarry), then selling.
  const quarry = playerBusinesses(state).find((b) => TRADES[b.trade].quarry);
  if (quarry) Q.contractsDaily(state, quarry);
  for (const b of playerBusinesses(state)) if (M.isMason(b) && b.crew) CM.commissionsDaily(state, b);
  GW.greatWorksDaily(state, playerBusinesses(state).find((b) => M.isMason(b)) || null);
  for (const b of businesses) {
    if (b.owner === 'npc' || b.autoSell) sellOutputs(state, b);
    serveCustomers(state, b);
  }
  // 5. The town lives: households use goods, settlers arrive, new orders appear.
  runTown(state);
  // 6. Wages build up daily and fall due at week end, with the lord's royalty.
  for (const b of businesses) b.wagesOwed += Q.dailyWage(b);
  if (state.day % CONFIG.daysPerWeek === 0) {
    R.ranksWeekly(state, addLog);
    for (const b of businesses) {
      if (b.wagesOwed) addCoin(state, b, -b.wagesOwed, 'Wages');
      b.wagesOwed = 0;
      if (b.owner === 'npc') npcWeeklyReview(state, b);
      b.weekNet = 0;
    }
    C.claimsWeekly(state, addLog);
    for (const b of businesses) if (b.owner === 'player' && b.supply) M.masonWeekly(state, b);
  }
  // 7. Prices move.
  updatePrices(state);

  // 8. Wrap up the day.
  for (const b of businesses) {
    b.ledger.last = b.ledger.current;
    b.ledger.days = [b.ledger.current, ...(b.ledger.days || [])].slice(0, CONFIG.daysPerWeek);
    b.ledger.current = [];
    b.lastReport = b.report;
  }
  if (state.player.coin < 0) {
    state.player.debtDays++;
    if (state.player.debtDays === 1) addLog(state, 'You are in debt. Clear it within a season or you go bankrupt.', 'bad');
    if (state.player.debtDays >= CONFIG.bankruptDays) {
      state.player.gameOver = 'bankrupt';
      addLog(state, 'Bankrupt: your debts went unpaid for a whole season.', 'bad');
    }
  } else state.player.debtDays = 0;

  if (state.day % CONFIG.daysPerSeason === 0) {
    C.claimsSeasonly(state, addLog);
    R.ranksSeasonly(state, addLog);
    seasonReport(state);
  }
  state.day++;
  return state;
}

function npcTakeOrders(state, b) {
  const max = 1 + Math.floor(b.workers / 3);
  for (const o of state.orders) {
    if (builderProjects(state, b).length >= max) break;
    if (o.status === 'open') acceptOrder(state, o.id, b);
  }
  builderAutoBuy(state, b);
}

function runTown(state) {
  const town = state.town;
  for (const [g, per10] of Object.entries(CONFIG.townUsePer10Pop)) {
    marketConsume(state, g, Math.round((town.population / 10) * per10 * (1 + GW.worksBonus(state, 'use'))));
  }
  const free = housing(state) - town.population;
  if (free > 0 && rngNext(state) < CONFIG.popGrowthChance + GW.worksBonus(state, 'pop')) {
    town.population++;
    if (updateRadius(state)) addLog(state, `The town has grown to ${town.population} people. New land opens up around the edge.`, 'good');
  }
  expireOrders(state);
  let pendingHomes = 0;
  for (const o of activeOrders(state)) pendingHomes += orderSpec(o).housing || 0;
  if (free + pendingHomes < 4) {
    const big = town.population >= CONFIG.townhouseMinPop && rngNext(state) < CONFIG.townhouseChance;
    postOrder(state, { type: big ? 'townhouse' : 'cottage', client: 'town', note: big ? 'A merchant family wants a townhouse' : 'A family wants a home' });
    addLog(state, `New order on the notice board: a ${big ? 'stone townhouse' : 'timber cottage'}.`);
  }
  const openWorkshop = activeOrders(state).some((o) => o.type === 'workshop' && o.client === 'town');
  if (town.population >= CONFIG.workshopOrderMinPop && !openWorkshop && state.day - town.lastWorkshopOrder >= CONFIG.workshopOrderEvery) {
    town.lastWorkshopOrder = state.day;
    postOrder(state, { type: 'workshop', client: 'town', note: 'A new trader wants a workshop' });
    addLog(state, 'New order on the notice board: a workshop for a new trader.');
  }
}

function seasonReport(state) {
  const worth = netWorth(state);
  const built = state.stats.built - state.stats.builtAtSeasonStart;
  const change = worth - state.player.seasonStartWorth;
  addLog(state, `Season over. The town raised ${built} new building${built === 1 ? '' : 's'} and now has ${state.town.population} people. Your net worth went ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)} coin.`, 'season');
  state.stats.builtAtSeasonStart = state.stats.built;
  state.player.seasonStartWorth = worth;
}

// ---------- Player actions ----------
// Each returns { ok, reason? } so the UI can show why something failed.

function ownBiz(state, bizId) {
  const b = getBusiness(state, bizId);
  return b && b.owner === 'player' ? b : null;
}

export function hire(state, bizId) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your business' };
  const c = canHire(state, b);
  if (!c.ok) return c;
  Q.addWorker(state, b);
  const w = b.crew ? b.crew.at(-1) : null;
  return { ok: true, worker: w };
}

export function fire(state, bizId, workerId = null) {
  const b = ownBiz(state, bizId);
  if (!b || b.workers <= 0) return { ok: false, reason: 'Nobody to let go' };
  Q.removeWorker(b, workerId);
  return { ok: true };
}

// ---------- The quarry ----------

function ownQuarry(state, bizId) {
  const b = ownBiz(state, bizId);
  return b && b.quarry ? b : null;
}
const noQuarry = { ok: false, reason: 'Not your quarry' };
// Pay, rest days, ale and training work for any business with a named crew (quarry or mason yard).
function ownCrew(state, bizId) {
  const b = ownBiz(state, bizId);
  return b && b.crew ? b : null;
}

export function quarryDig(state, bizId, siteId = null) {
  const b = ownQuarry(state, bizId);
  return b ? Q.startDig(state, b, siteId) : noQuarry;
}
export function quarryFace(state, bizId, face, siteId = null) {
  const b = ownQuarry(state, bizId);
  return b ? Q.setFace(state, b, face, siteId) : noQuarry;
}
export function quarryJob(state, bizId, workerId, job) {
  const b = ownQuarry(state, bizId);
  return b ? Q.setJob(state, b, workerId, job) : noQuarry;
}
// Send a miner to the town pit (siteId null) or to one of your claims.
export function quarrySite(state, bizId, workerId, siteId) {
  const b = ownQuarry(state, bizId);
  return b ? Q.setSite(state, b, workerId, siteId) : noQuarry;
}
export function claimBuy(state, bizId, claimId) {
  const b = ownQuarry(state, bizId);
  if (!b) return { ok: false, reason: 'Only a quarry can work a claim' };
  const r = C.buyClaim(state, b, claimId);
  if (r.ok) addLog(state, `You bought the ${C.getClaim(state, claimId).name} claim. Send miners there from the crew list.`, 'good');
  return r;
}
export function buyRank(state, bizId) {
  const b = ownBiz(state, bizId);
  return b ? R.buyRank(state, b, addLog) : { ok: false, reason: 'Not your business' };
}
export function claimPit(state, bizId, claimId) {
  const b = ownQuarry(state, bizId);
  return b ? C.openPit(state, b, claimId) : noQuarry;
}
export function quarryPay(state, bizId, level) {
  const b = ownCrew(state, bizId);
  return b ? Q.setPay(b, level) : noQuarry;
}
export function quarryRestDay(state, bizId, on) {
  const b = ownCrew(state, bizId);
  if (!b) return noQuarry;
  b.restDay = !!on;
  return { ok: true };
}
export function quarryMend(state, bizId) {
  const b = ownQuarry(state, bizId);
  return b ? Q.mendTools(state, b) : noQuarry;
}
export function quarryShore(state, bizId, siteId = null) {
  const b = ownQuarry(state, bizId);
  return b ? Q.shorePit(state, b, siteId) : noQuarry;
}
export function claimPump(state, bizId, claimId) {
  const b = ownQuarry(state, bizId);
  return b ? Q.buyClaimPump(state, b, claimId, INTERIOR_ITEMS.pump.cost) : noQuarry;
}
export function quarryAutoCare(state, bizId, on) {
  const b = ownQuarry(state, bizId);
  if (!b) return noQuarry;
  b.autoCare = !!on;
  return { ok: true };
}
export function quarryAle(state, bizId) {
  const b = ownCrew(state, bizId);
  return b ? Q.standAle(state, b) : noQuarry;
}
// ---------- The mason yard ----------
function ownMason(state, bizId) {
  const b = ownBiz(state, bizId);
  return b && M.isMason(b) && b.tools ? b : null;
}
const noMason = { ok: false, reason: 'Not your mason yard' };
export function masonMend(state, bizId) {
  const b = ownMason(state, bizId);
  return b ? M.mendMasonTools(state, b) : noMason;
}
export function masonTools(state, bizId, tier) {
  const b = ownMason(state, bizId);
  const r = b ? M.buyMasonTools(state, b, tier) : noMason;
  if (r.ok) addLog(state, `You bought ${MASON.tools.tiers[tier].name.toLowerCase()}.`, 'good');
  return r;
}
export function masonBench(state, bizId, itemId) {
  const b = ownMason(state, bizId);
  return b ? M.upgradeBench(state, b, itemId) : noMason;
}
export function commissionAccept(state, bizId, id) {
  const b = ownMason(state, bizId);
  return b ? CM.acceptCommission(state, b, id) : noMason;
}
export function commissionDecline(state, bizId, id) {
  const b = ownMason(state, bizId);
  return b ? CM.declineCommission(state, b, id) : noMason;
}
export function greatWorkDeliver(state, bizId, good, qty) {
  const b = ownMason(state, bizId);
  return b ? GW.deliverGreatWork(state, b, good, qty) : noMason;
}
export function masonSupply(state, bizId, good, qty) {
  const b = ownMason(state, bizId);
  return b ? M.setSupply(state, b, good, qty) : noMason;
}

export function quarryTrain(state, bizId, workerId) {
  const b = ownCrew(state, bizId);
  return b ? Q.trainWorker(state, b, workerId) : noQuarry;
}
export function contractAccept(state, id) {
  return Q.acceptContract(state, id);
}
export function contractDecline(state, id) {
  return Q.declineContract(state, id);
}
// Hand over stone right now instead of waiting for the end of the day.
export function contractDeliver(state, id) {
  const b = playerBusinesses(state).find((x) => x.quarry);
  const c = state.contracts.find((x) => x.id === id);
  if (!b || !c || c.status !== 'active') return { ok: false, reason: 'Nothing to deliver' };
  if (!Q.jobNeed(c)) return { ok: false, reason: 'This week\'s share is already delivered' };
  const n = Q.deliverTo(b, c);
  if (n <= 0) return { ok: false, reason: `You have no ${goodName(c.good)} in stock` };
  if (!Q.isContract(c) && c.delivered >= c.qty) Q.finishContract(state, b, c);
  return { ok: true, count: n };
}

export function changePlan(state, bizId, recipe, delta) {
  const b = ownBiz(state, bizId);
  if (!b || !(TRADES[b.trade].recipes || []).includes(recipe)) return { ok: false, reason: 'Cannot make that here' };
  const next = Math.max(0, (b.plan[recipe] || 0) + delta);
  if (delta > 0 && planLabor(b) + RECIPES[recipe].labor * delta > laborCapacity(b)) {
    return { ok: false, reason: 'Not enough workers for more. Hire someone or make less of something else.' };
  }
  b.plan[recipe] = next;
  return { ok: true };
}

export function setFlag(state, bizId, flag, value) {
  const b = ownBiz(state, bizId);
  if (!b || !['autoBuy', 'autoSell'].includes(flag)) return { ok: false };
  b[flag] = !!value;
  return { ok: true };
}

export function buy(state, bizId, good, qty) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your business' };
  const m = state.market.goods[good];
  if (m.stock < 1) return { ok: false, reason: `The market has no ${goodName(good)} left` };
  if (freeSpace(b) < 1) return { ok: false, reason: 'Your storage is full' };
  if (getCoin(state, b) < m.price) return { ok: false, reason: 'Not enough coin' };
  const n = marketBuy(state, b, good, qty);
  return { ok: n > 0, count: n };
}

export function sell(state, bizId, good, qty) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your business' };
  if (GOODS[good].shopOnly) return { ok: false, reason: `The market does not trade ${goodName(good)}. Customers buy it at a quarry's shop.` };
  const n = marketSell(state, b, good, qty);
  return n > 0 ? { ok: true, count: n } : { ok: false, reason: 'Nothing to sell' };
}

export function playerAcceptOrder(state, orderId, bizId, x = null, y = null) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your business' };
  return acceptOrder(state, orderId, b, x, y);
}

// ---------- Owning more buildings ----------

export function ownershipStatus(state) {
  const owned = playerBusinesses(state).length;
  const pending = state.orders.filter((o) => o.client === 'player' && o.type === 'workshop' && ['open', 'accepted', 'building'].includes(o.status)).length;
  const count = owned + pending;
  const need = CONFIG.ownershipUnlocks[count - 1];
  const worth = netWorth(state);
  return { count, need: need ?? null, worth, unlocked: need != null && worth >= need };
}

// A first building in a new profession is always allowed; a second in the same trade needs rank 2 there.
export function sameTradeBlock(state, trade) {
  const mine = playerBusinesses(state).filter((b) => b.trade === trade);
  const pending = state.orders.some((o) => o.client === 'player' && o.type === 'workshop' && o.newTrade === trade && ['open', 'accepted', 'building'].includes(o.status));
  if (!mine.length && !pending) return null;
  const rank = Math.max(1, ...mine.map((b) => b.rank || 1));
  if (rank < RANKS.claimRank) return `A second ${TRADES[trade].site.toLowerCase()} needs rank ${RANKS.claimRank} in that trade`;
  return null;
}

export function commissionWorkshop(state, trade, x, y) {
  if (!TRADES[trade]) return { ok: false, reason: 'Unknown trade' };
  const s = ownershipStatus(state);
  if (!s.unlocked) return { ok: false, reason: s.need == null ? 'You own as many buildings as this build allows' : `Reach ${s.need} net worth first` };
  const same = sameTradeBlock(state, trade);
  if (same) return { ok: false, reason: same };
  const check = canPlaceBuilding(state, 'workshop', x, y);
  if (!check.ok) return check;
  const order = postOrder(state, { type: 'workshop', client: 'player', newTrade: trade, plot: { x, y }, note: `Your new ${TRADES[trade].site.toLowerCase()}` });
  addLog(state, `You ordered a workshop for a new ${TRADES[trade].site.toLowerCase()}. The builder will charge ${order.payment} coin when it is done.`);
  return { ok: true, order };
}

// ---------- Making a building or pit bigger ----------

// What a strip would cost, and whether it can be ordered now.
export function expansionQuote(state, bizId, part, side) {
  const b = getBusiness(state, bizId);
  const grid = b && (part === 'pit' ? b.pit : b.interior);
  if (!grid || !EXPANSION[part] || !['x', 'y'].includes(side)) return { ok: false, reason: 'Cannot extend that' };
  const spec = expansionSpec(b, part, side);
  const max = EXPANSION[part].max[side === 'x' ? 0 : 1];
  if ((side === 'x' ? grid.w : grid.h) >= max) return { ok: false, reason: `It is as ${side === 'x' ? 'wide' : 'long'} as it can go`, spec };
  if (pendingExpansion(state, b.id, part)) return { ok: false, reason: 'An extension is already on order. Wait for the builder to finish it.', spec };
  return { ok: true, spec };
}

export function requestExpansion(state, bizId, part, side) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your building' };
  const q = expansionQuote(state, bizId, part, side);
  if (!q.ok) return q;
  if (state.player.coin < q.spec.payment) return { ok: false, reason: `Needs ${q.spec.payment} coin to pay the builder` };
  const order = postExpansion(state, b, part, side);
  addLog(state, `You ordered a ${q.spec.name.toLowerCase()}. A builder will charge ${order.payment} coin, half when work starts.`);
  return { ok: true, order };
}

// ---------- Interiors ----------

function itemCostPlan(state, b, type) {
  const cost = INTERIOR_ITEMS[type].cost;
  const fromStock = {};
  const toBuy = {};
  let coin = 0;
  for (const [g, q] of Object.entries(cost)) {
    const have = Math.min(b.stock[g] || 0, q);
    fromStock[g] = have;
    if (q > have) {
      toBuy[g] = q - have;
      coin += (q - have) * buyPrice(state, g);
    }
  }
  return { fromStock, toBuy, coin: Math.round(coin * 10) / 10 };
}

export function interiorItemQuote(state, bizId, type) {
  const b = getBusiness(state, bizId);
  return itemCostPlan(state, b, type);
}

export function placeInteriorItem(state, bizId, type, x, y, rot = 0) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your building' };
  if (!INTERIOR_ITEMS[type]) return { ok: false, reason: 'Unknown item' };
  const grid = gridFor(b, type);
  if (!grid) return { ok: false, reason: INTERIOR_ITEMS[type].yard ? "That goes in a mason's yard" : 'That goes in a quarry pit' };
  if (b.pit && type === 'station') {
    return { ok: false, reason: b.quarry ? 'Miners work in the pit. Make the pit bigger for more of them.' : 'Masons work at banker benches in the yard.' };
  }
  const caps = { winch: [QUARRY.maxWinches, 'winches'], sorter: [QUARRY.maxSorters, 'sorting tables'], pump: [QUARRY.water.maxPumps, 'pumps'], sawpit: [MASON.maxSawpits, 'saw pits'], frame: [MASON.maxFrames, 'lifting frames'] };
  if (caps[type] && grid.items.filter((i) => i.type === type).length >= caps[type][0]) {
    return { ok: false, reason: `${caps[type][0]} ${caps[type][1]} is the most that helps` };
  }
  if (!canPlaceItem(grid, type, x, y, rot)) return { ok: false, reason: 'Does not fit there' };
  const plan = itemCostPlan(state, b, type);
  for (const [g, q] of Object.entries(plan.toBuy)) {
    if (state.market.goods[g].stock < q) return { ok: false, reason: `The market is short of ${goodName(g)}` };
  }
  if (plan.coin > getCoin(state, b)) return { ok: false, reason: `Needs ${plan.coin} coin for materials` };
  // Only touch goods actually taken: subtracting from a missing entry would make it NaN.
  for (const [g, q] of Object.entries(plan.fromStock)) if (q > 0) b.stock[g] -= q;
  for (const [g, q] of Object.entries(plan.toBuy)) {
    const m = state.market.goods[g];
    m.stock -= q;
    m.bought += q;
    addCoin(state, b, -q * m.price, 'Furnishing');
  }
  grid.items.push({ id: state.nextId++, type, x, y, rot });
  return { ok: true, spent: Math.round(plan.coin), bought: plan.toBuy };
}

export function removeInteriorItem(state, bizId, itemId) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your building' };
  const found = findItem(b, itemId);
  if (!found) return { ok: false, reason: 'Nothing there' };
  const { grid, item: it } = found;
  const d = INTERIOR_ITEMS[it.type];
  const stats = interiorStats(b);
  if (d.slots && stats.slots - d.slots < b.workers) return { ok: false, reason: 'Your workers use this station. Let someone go first.' };
  if (d.storage && TRADES[b.trade].baseStorage + stats.storage - d.storage < storageUsed(b)) return { ok: false, reason: 'Your stock would not fit without it' };
  grid.items = grid.items.filter((i) => i.id !== itemId);
  // Materials come back to your stock.
  for (const [g, q] of Object.entries(d.cost)) b.stock[g] = (b.stock[g] || 0) + q;
  return { ok: true };
}

export function moveInteriorItem(state, bizId, itemId, x, y, rot) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your building' };
  const found = findItem(b, itemId);
  if (!found) return { ok: false, reason: 'Nothing there' };
  const it = found.item;
  if (!canPlaceItem(found.grid, it.type, x, y, rot, it.id)) return { ok: false, reason: 'Does not fit there' };
  Object.assign(it, { x, y, rot });
  return { ok: true };
}

// ---------- Saving ----------

export function saveToJson(state) {
  return JSON.stringify(state);
}

export function loadFromJson(json) {
  const s = JSON.parse(json);
  if (s && s.version === 1) migrateV1(s);
  if (s && s.version === 2) migrateV2(s);
  if (s && s.version === 3) migrateV3(s);
  if (s && s.version === 4) migrateV4(s);
  if (s && s.version === 5) migrateV5(s);
  if (s && s.version === 6) migrateV6(s);
  if (s && s.version === 7) migrateV7(s);
  if (s && s.version === 8) migrateV8(s);
  if (s && s.version === 9) migrateV9(s);
  if (s && s.version === 10) migrateV10(s);
  if (s && s.version === 11) migrateV11(s);
  if (s && s.version === 12) migrateV12(s);
  if (s && s.version === 13) migrateV13(s);
  if (s && s.version === 14) migrateV14(s);
  if (s && s.version === SAVE_VERSION) { wholeCoins(s); repairStock(s); }
  if (!s || s.version !== SAVE_VERSION) throw new Error('This save is from a different version of the game');
  return s;
}

// Saves hit by the furnishing bug (fixed 2026-12-08) have NaN or null stock, which stops all work.
function repairStock(s) {
  for (const b of s.businesses) {
    for (const [g, q] of Object.entries(b.stock)) if (!Number.isFinite(q)) b.stock[g] = 0;
  }
}

// Saves from before coin was whole: round purses, prices and ledgers.
function wholeCoins(s) {
  s.player.coin = Math.round(s.player.coin);
  for (const b of s.businesses) {
    b.coin = Math.round(b.coin);
    b.wagesOwed = Math.round(b.wagesOwed);
    b.weekNet = Math.round(b.weekNet || 0);
    for (const l of [...b.ledger.current, ...b.ledger.last]) l.amount = Math.round(l.amount);
  }
  for (const m of Object.values(s.market.goods)) {
    if (m.exact == null) m.exact = m.price;
    m.price = Math.max(1, Math.round(m.price));
    m.prevPrice = Math.round(m.prevPrice);
  }
}

// Version 1 had one stone grade and no crew, layers or contracts.
function migrateV1(s) {
  for (const g of ['goodstone', 'finestone']) {
    const d = GOODS[g];
    s.market.goods[g] = { stock: d.target, price: d.base, exact: d.base, prevPrice: d.base, history: [d.base], sold: 0, bought: 0, used: 0, imported: 0, exported: 0 };
  }
  s.player.reputation = QUARRY.startRep;
  s.contracts = [];
  for (const b of s.businesses) if (TRADES[b.trade].quarry) Q.initQuarry(s, b);
  s.version = 2;
}

// Version 2 quarries had work stations in one big yard. Now they have a building and a pit.
function migrateV2(s) {
  const next = () => s.nextId++;
  for (const b of s.businesses) {
    if (!TRADES[b.trade].quarry || b.pit) continue;
    const [pw, ph] = BUILDING_TYPES.quarry.pit;
    // Big enough for the crew they already have.
    const rows = Math.max(ph, Math.ceil((b.workers * QUARRY.pitTilesPerMiner) / pw));
    b.pit = defaultPit(pw, rows, next);
    const old = b.interior.items;
    const [fw, fh] = BUILDING_TYPES.quarry.interior;
    b.interior = { w: fw, h: fh, items: [] };
    for (const it of old) {
      if (it.type === 'station') continue;
      if (!autoPlace(b.interior, it.type, next)) {
        // No room: the materials go back to stock.
        for (const [g, q] of Object.entries(INTERIOR_ITEMS[it.type].cost)) b.stock[g] = (b.stock[g] || 0) + q;
      }
    }
  }
  s.version = 3;
}

// Version 3 quarries had no tool wear, shoring or floodwater.
function migrateV3(s) {
  for (const b of s.businesses) {
    if (!b.quarry) continue;
    Object.assign(b.quarry, { tools: b.quarry.tools ?? 100, supports: b.quarry.supports ?? 100, water: b.quarry.water ?? 0 });
    b.autoCare = b.autoCare ?? false;
  }
  s.version = 4;
}

// Version 4 shops had no door. migrateV7 puts one in.
function migrateV4(s) {
  s.version = 5;
}

// Up to version 7 the door was on the front row. Now it is in the far left wall.
function migrateV7(s) {
  for (const b of s.businesses) {
    if (!b.interior) continue;
    delete b.interior.doorX;
    b.interior.doorY = pickDoorY(b.interior);
  }
  s.version = 8;
}

// Version 5 had no claims outside town.
function migrateV5(s) {
  s.claims = C.makeClaims();
  s.version = 6;
}

// Version 6 claims were one plot and could not flood or cave in.
function migrateV6(s) {
  for (const c of s.claims || []) {
    const d = CLAIMS.sites.find((x) => x.id === c.id);
    if (d) Object.assign(c, { x: d.x, y: d.y });
    Object.assign(c, { supports: c.supports ?? 100, water: c.water ?? 0, pumps: c.pumps ?? 0 });
  }
  s.version = 7;
}

// Version 8 had no ranks. Everyone starts at the bottom of their ladder except the town's
// other owners, who are established; ranks already earned come at the next week end.
function migrateV8(s) {
  for (const b of s.businesses) {
    b.rank = b.owner === 'player' ? 1 : RANKS.npcStartRank;
    b.since = b.since ?? 1;
  }
  s.version = 9;
}

// Version 9 did not record what extensions cost. Estimate it from the tiles added since the start.
function migrateV9(s) {
  for (const b of s.businesses) {
    if (b.builtValue != null) continue;
    let v = 0;
    const type = BUILDING_TYPES[getBuilding(s, b.buildingId)?.type];
    for (const [part, grid, start] of [['floor', b.interior, type && type.interior], ['pit', b.pit, type && type.pit]]) {
      if (!grid || !start) continue;
      const extra = Math.max(0, grid.w * grid.h - start[0] * start[1]);
      for (const [g, q] of Object.entries(EXPANSION[part].perTile)) v += extra * q * GOODS[g].base * CONFIG.orderMarkup;
    }
    b.builtValue = Math.round(v);
  }
  s.version = 10;
}

// Version 10 masons had no crew and made one kind of block.
function migrateV10(s) {
  for (const g of ['goodblock', 'fineblock', 'rubble']) {
    if (s.market.goods[g]) continue;
    const d = GOODS[g];
    s.market.goods[g] = { stock: d.target, price: d.base, exact: d.base, prevPrice: d.base, history: [d.base], sold: 0, bought: 0, used: 0, imported: 0, exported: 0 };
  }
  for (const b of s.businesses) {
    if (b.trade !== 'stoneworker') continue;
    if (b.plan.block2) { b.plan.goodblock = Math.ceil(b.plan.block2 / 2); delete b.plan.block2; }
    if (!b.crew) M.initMason(s, b);
  }
  s.version = 11;
}

// Version 11 masons worked at stations in the shop. Now the shop sells and the crew works in a yard.
function migrateV11(s) {
  const next = () => s.nextId++;
  for (const b of s.businesses) {
    if (b.trade !== 'stoneworker' || b.pit) continue;
    b.interior.items = b.interior.items.filter((it) => it.type !== 'station');
    const [w, h] = TRADES.stoneworker.yard;
    b.pit = defaultYard(w, h, b.workers, next);
  }
  s.version = 12;
}

// Version 12 masons had no tools to wear out and no stone deliveries.
function migrateV12(s) {
  for (const b of s.businesses) {
    if (b.trade !== 'stoneworker') continue;
    b.tools = b.tools || { cond: 100, tier: 'common' };
    b.supply = b.supply || {};
  }
  s.version = 13;
}

// Version 13 had no carved products or commissions.
function migrateV13(s) {
  for (const g of GOOD_ORDER) {
    if (s.market.goods[g]) continue;
    const d = GOODS[g];
    s.market.goods[g] = { stock: d.target, price: d.base, exact: d.base, prevPrice: d.base, history: [d.base], sold: 0, bought: 0, used: 0, imported: 0, exported: 0 };
  }
  for (const b of s.businesses) if (b.trade === 'stoneworker') b.commissions = b.commissions || [];
  s.version = 14;
}

// Version 14 had no great works.
function migrateV14(s) {
  GW.initGreatWorks(s);
  s.version = 15;
}

// Move the shop door along the far left wall.
export function moveDoor(state, bizId, y) {
  const b = ownBiz(state, bizId);
  if (!b) return { ok: false, reason: 'Not your building' };
  const g = b.interior;
  if (y < 0 || y >= g.h) return { ok: false, reason: 'The door goes in the left wall' };
  const it = g.items.find((i) => { const [w, h] = itemSize(i.type, i.rot); return i.x === 0 && y >= i.y && y < i.y + h; });
  if (it) return { ok: false, reason: 'Something is in the way. Move it first.' };
  g.doorY = y;
  return { ok: true };
}

// Re-exported so the UI needs only this module.
export {
  TRADES, TRADE_ORDER, BUILDING_TYPES, INTERIOR_ITEMS, INTERIOR_ORDER, GOODS, GOOD_ORDER, CONFIG, RECIPES, orderPayment,
  housing, laborPool, workerSlots, storageUsed, storageCap, interiorStats, itemSize, canPlaceItem,
  canPlaceBuilding, validPlots, builderProjects, activeOrders, getBuilding, laborCapacity, planLabor,
  sellPrice, buyPrice, QUARRY, MASON, goodName, QUARRY_FLOOR_ORDER, MASON_FLOOR_ORDER, PIT_ORDER, YARD_ORDER, EXPANSION, CUSTOMERS, PRODUCTS, GRADES, productId,
  orderSpec, pendingExpansion, hasShop, customersExpected, pitSlots, winchCount, shopLayout, doorCell, LAYOUT, CLAIMS, RANKS,
};
export { netWorth };
export const ranks = { name: R.rankName, progress: R.rankProgress, buyQuote: R.buyQuote, royalty: R.weeklyRoyalty, topOthers: R.topRankOthers, worth: R.rankWorth };
export const mason = { stations: M.stationsFor, cap: M.recipeCap, reserve: CM.commissionReserve, yard: M.yardLayout, tier: M.toolTier, wear: M.toolWear, mendQuote: M.mendQuote, benchQuote: M.benchUpgradeQuote, supplyPrice: M.supplyPrice, canFine: M.canCutFine, seatOf: M.seatOf, wage: M.masonWage, value: M.cutValue, capacity: M.masonCapacity, odds: M.yardOdds, labor: M.masonLabor, isMason: M.isMason };
export const claims = { canBuy: C.canBuyClaim, at: C.claimAt, get: C.getClaim, pitCost: C.pitCost, stoneLeft: C.stoneLeft };
export const quarry = {
  forecast: Q.quarryForecast, faceInfo: Q.faceInfo, levelInfo: Q.levelInfo, moraleWord: Q.moraleWord,
  dailyWage: Q.dailyWage, repTier: Q.repTier, isRestDay: Q.isRestDay, reserve: Q.contractReserve,
  isContract: Q.isContract, jobNeed: Q.jobNeed,
  seasonOf: Q.seasonOf, season: Q.season, toolMult: Q.toolMult, waterMult: Q.waterMult, caveChance: Q.caveChance,
  mendQuote: Q.mendQuote, shoreQuote: Q.shoreQuote, pitCount,
  sitesOf: Q.sitesOf, siteOf: Q.siteOf, siteCap: Q.siteCap, crewAt: Q.crewAt, onTheRoad: Q.onTheRoad, pumpsAt: Q.pumpsAt, layerMix: Q.layerMix, ownedClaims: Q.ownedClaims,
};
export const greatWorks = { stage: GW.currentStage, def: GW.workDef, can: GW.canDeliver, pay: GW.piecePay, bonus: GW.worksBonus, data: GW_DATA };
