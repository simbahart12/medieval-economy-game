// Building orders and the builder's work on them.
import { BUILDING_TYPES, GOODS, CONFIG, TRADES, TRADE_ORDER, EXPANSION } from './data.js';
import { round1 } from './rng.js';
import { canPlaceBuilding, autoPlot } from './town.js';
import { addCoin } from './accounts.js';
import { marketBuy } from './market.js';
import { newId, createBusiness } from './business.js';

// What an order builds: a building type, or an extension to a business's floor or pit.
export function orderSpec(order) {
  return order.expand || BUILDING_TYPES[order.type];
}

export function orderPayment(type) {
  return specPayment(BUILDING_TYPES[type]);
}

function specPayment(bt) {
  let value = 0;
  for (const [g, q] of Object.entries(bt.materials)) value += GOODS[g].base * q;
  return Math.round(value * CONFIG.orderMarkup + bt.buildDays * CONFIG.laborFeePerDay);
}

export function addLog(state, text, kind = 'info') {
  state.log.unshift({ day: state.day, text, kind });
  if (state.log.length > 80) state.log.length = 80;
}

// client: 'town' (townsfolk pay) or 'player' (you pay on completion).
export function postOrder(state, { type, client, newTrade = null, plot = null, note = '' }) {
  const order = {
    id: newId(state),
    type,
    client,
    newTrade,
    note,
    payment: orderPayment(type),
    posted: state.day,
    status: 'open', // open -> accepted -> building -> done (or expired)
    builderId: null,
    buildingId: null,
    laborNeeded: BUILDING_TYPES[type].buildDays * CONFIG.crewSize,
    laborDone: 0,
  };
  if (plot) order.buildingId = addBuilding(state, type, plot.x, plot.y, 'planned').id;
  state.orders.push(order);
  return order;
}

// part: 'floor' (the building) or 'pit' (a quarry pit). side: 'x' adds a column, 'y' a row.
export function expansionSpec(biz, part, side) {
  const grid = part === 'pit' ? biz.pit : biz.interior;
  const e = EXPANSION[part];
  const tiles = side === 'x' ? grid.h : grid.w;
  const materials = {};
  for (const [g, q] of Object.entries(e.perTile)) materials[g] = q * tiles;
  const spec = { name: part === 'pit' && !biz.quarry ? e.yardName : e.name, bizId: biz.id, part, side, tiles, materials, buildDays: Math.ceil(tiles / e.tilesPerDay) };
  spec.payment = specPayment(spec);
  return spec;
}

export function postExpansion(state, biz, part, side) {
  const spec = expansionSpec(biz, part, side);
  const order = {
    id: newId(state),
    type: 'expansion',
    expand: spec,
    client: biz.owner === 'player' ? 'player' : 'town',
    newTrade: null,
    note: `${spec.name} for ${biz.name.replace(/^Your/, 'your')}`,
    payment: spec.payment,
    posted: state.day,
    status: 'open',
    builderId: null,
    buildingId: biz.buildingId,
    laborNeeded: spec.buildDays * CONFIG.crewSize,
    laborDone: 0,
  };
  state.orders.push(order);
  return order;
}

export function pendingExpansion(state, bizId, part) {
  return state.orders.find((o) => o.expand && o.expand.bizId === bizId && o.expand.part === part
    && ['open', 'accepted', 'building'].includes(o.status)) || null;
}

export function addBuilding(state, type, x, y, status = 'built') {
  const bt = BUILDING_TYPES[type];
  const b = { id: newId(state), type, x, y, w: bt.w, h: bt.h, status, businessId: null };
  state.buildings.push(b);
  return b;
}

export function getBuilding(state, id) {
  return state.buildings.find((b) => b.id === id) || null;
}

export function activeOrders(state) {
  return state.orders.filter((o) => o.status === 'open' || o.status === 'accepted' || o.status === 'building');
}

export function builderProjects(state, biz) {
  return state.orders.filter((o) => o.builderId === biz.id && (o.status === 'accepted' || o.status === 'building'));
}

// The builder takes an order. If the order has no plot yet, x/y picks one (or the nearest free plot).
export function acceptOrder(state, orderId, builder, x = null, y = null) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order || order.status !== 'open') return { ok: false, reason: 'That order is no longer open' };
  if (TRADES[builder.trade].kind !== 'build') return { ok: false, reason: 'Only a builder can take building orders' };
  if (!order.buildingId) {
    let plot = x === null ? autoPlot(state, order.type) : { x, y };
    if (!plot) return { ok: false, reason: 'No free plot in town' };
    const check = canPlaceBuilding(state, order.type, plot.x, plot.y);
    if (!check.ok) return check;
    order.buildingId = addBuilding(state, order.type, plot.x, plot.y, 'planned').id;
  }
  order.status = 'accepted';
  order.builderId = builder.id;
  order.deposit = Math.round(order.payment * CONFIG.orderDeposit);
  payClient(state, order, builder, order.deposit, 'Building deposits');
  return { ok: true, order };
}

export function missingMaterials(biz, order) {
  const need = {};
  for (const [g, q] of Object.entries(orderSpec(order).materials)) {
    const have = biz.stock[g] || 0;
    if (have < q) need[g] = q - have;
  }
  return need;
}

// Buy what the first project still needs. Later projects wait their turn.
export function builderAutoBuy(state, biz) {
  let reserved = {};
  for (const o of builderProjects(state, biz)) {
    if (o.status !== 'accepted') continue;
    for (const [g, q] of Object.entries(orderSpec(o).materials)) {
      const have = (biz.stock[g] || 0) - (reserved[g] || 0);
      if (have < q) marketBuy(state, biz, g, q - Math.max(0, have));
      reserved[g] = (reserved[g] || 0) + q;
    }
    if (Object.keys(missingMaterials(biz, o)).length) break;
  }
}

export function runBuilder(state, biz) {
  const rep = biz.report;
  // Start any project whose materials are all in stock.
  for (const o of builderProjects(state, biz)) {
    if (o.status === 'accepted' && Object.keys(missingMaterials(biz, o)).length === 0) {
      for (const [g, q] of Object.entries(orderSpec(o).materials)) {
        biz.stock[g] -= q;
        rep.used[g] = (rep.used[g] || 0) + q;
      }
      o.status = 'building';
      // An extension is built onto a working building, which stays open.
      if (!o.expand) getBuilding(state, o.buildingId).status = 'construction';
    }
  }
  let labor = biz.workers * TRADES.builder.laborPerWorker;
  const building = builderProjects(state, biz).filter((o) => o.status === 'building');
  if (!building.length && builderProjects(state, biz).length) rep.note = 'Waiting for materials';
  const done = [];
  let worked = 0;
  for (const o of building) {
    const use = Math.min(labor, o.laborNeeded - o.laborDone);
    worked += use;
    if (o.laborDone + use >= o.laborNeeded) done.push(orderSpec(o).name.toLowerCase());
    o.laborDone += use;
    labor -= use;
    if (o.laborDone >= o.laborNeeded) completeOrder(state, o, biz);
    if (labor <= 0) break;
  }
  if (worked) rep.work = `${worked} worker-day${worked === 1 ? '' : 's'} of building${done.length ? `, finished a ${done.join(' and a ')}` : ''}`;
}

export function completeOrder(state, order, builder) {
  const b = getBuilding(state, order.buildingId);
  order.status = 'done';
  order.doneDay = state.day;
  payClient(state, order, builder, order.payment - (order.deposit || 0), 'Building orders paid');
  if (order.expand) {
    const e = order.expand;
    const biz = state.businesses.find((x) => x.id === e.bizId);
    if (biz) biz.builtValue = (biz.builtValue || 0) + order.payment; // counts toward net worth
    const grid = biz && (e.part === 'pit' ? biz.pit : biz.interior);
    if (grid) {
      if (e.side === 'x') grid.w++;
      else grid.h++;
      if (biz.owner === 'player') {
        addLog(state, e.part === 'pit'
          ? biz.quarry ? `Your pit is bigger: ${grid.w} by ${grid.h}, room for more miners.` : `Your yard is bigger: ${grid.w} by ${grid.h}, room for more benches.`
          : `Your shop is bigger: ${grid.w} by ${grid.h}, room for more customers.`, 'good');
      }
    }
    return;
  }
  b.status = 'built';
  const bt = BUILDING_TYPES[order.type];
  state.stats.built++;
  if (order.type === 'workshop') {
    const trade = order.newTrade || neediestTrade(state);
    const owner = order.client === 'player' ? 'player' : 'npc';
    const biz = createBusiness(state, { trade, owner, building: b, workers: owner === 'player' ? 0 : 1 });
    addLog(state, owner === 'player'
      ? `Your new ${TRADES[trade].site.toLowerCase()} is finished. Hire workers to get it going.`
      : `${biz.name} opened in a new workshop.`, owner === 'player' ? 'good' : 'info');
  } else {
    addLog(state, `A new ${bt.name.toLowerCase()} was finished. Room for ${bt.housing} more townsfolk.`, 'good');
  }
}

// Money from the client to the builder. Townsfolk pay from outside the sim; the player pays from their purse.
function payClient(state, order, builder, amount, label) {
  if (order.client === 'player' && builder.owner === 'player') return;
  addCoin(state, builder, amount, label);
  if (order.client === 'player') {
    state.player.coin = Math.round(state.player.coin - amount);
    const first = state.businesses.find((x) => x.owner === 'player');
    if (first) {
      const l = `Paid builder for your ${orderSpec(order).name.toLowerCase()}`;
      const line = first.ledger.current.find((x) => x.label === l);
      if (line) line.amount = Math.round(line.amount - amount);
      else first.ledger.current.push({ label: l, amount: -amount });
    }
  }
}

// The trade whose main good is most scarce gets the next NPC workshop.
export function neediestTrade(state) {
  let best = 'woodworker';
  let bestRatio = -1;
  for (const t of TRADE_ORDER) {
    const out = TRADES[t].outputs[0];
    if (!out) continue;
    const m = state.market.goods[out];
    const ratio = m.price / GOODS[out].base;
    if (ratio > bestRatio) { bestRatio = ratio; best = t; }
  }
  return best;
}

export function expireOrders(state) {
  for (const o of state.orders) {
    if (o.status === 'open' && state.day - o.posted >= CONFIG.orderExpiryDays && o.client === 'town') {
      o.status = 'expired';
      if (o.buildingId && !o.expand) state.buildings = state.buildings.filter((b) => b.id !== o.buildingId);
      addLog(state, `Nobody took the order for a ${orderSpec(o).name.toLowerCase()}. It was withdrawn.`, 'warn');
    }
  }
  // Keep the list short: drop finished orders older than a season.
  state.orders = state.orders.filter((o) => !(o.status === 'done' || o.status === 'expired') || state.day - o.posted < 30);
}
