import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/sim/game.js';

const run = (s, days) => { for (let i = 0; i < days; i++) G.endDay(s); return s; };
const mine = (s) => G.playerBusinesses(s)[0];

test('a new game has the five businesses, a market and an opening order', () => {
  const s = G.newGame({ trade: 'miner', seed: 1 });
  assert.equal(s.businesses.length, 5);
  assert.deepEqual(s.businesses.map((b) => b.trade).sort(), ['builder', 'lumber', 'miner', 'stoneworker', 'woodworker']);
  assert.equal(G.playerBusinesses(s).length, 1);
  assert.equal(mine(s).trade, 'miner');
  assert.ok(s.buildings.some((b) => b.type === 'market'));
  assert.equal(G.activeOrders(s).length, 1);
});

test('the same seed plays out the same way', () => {
  const a = run(G.newGame({ trade: 'woodworker', seed: 7 }), 40);
  const b = run(G.newGame({ trade: 'woodworker', seed: 7 }), 40);
  assert.equal(G.saveToJson(a), G.saveToJson(b));
});

test('save files round-trip', () => {
  const s = run(G.newGame({ trade: 'lumber', seed: 3 }), 10);
  const loaded = G.loadFromJson(G.saveToJson(s));
  run(s, 5);
  run(loaded, 5);
  assert.equal(G.saveToJson(s), G.saveToJson(loaded));
});

for (const trade of G.TRADE_ORDER.filter((t) => t !== 'builder')) {
  test(`playing ${trade} on autopilot for a season grows the town`, () => {
    const s = run(G.newGame({ trade, seed: 42 }), 30);
    assert.ok(s.stats.built >= 3, `only ${s.stats.built} buildings went up`);
    assert.ok(s.town.population > G.CONFIG.startPopulation);
    assert.ok(s.player.coin > 0, `player ended at ${s.player.coin} coin`);
  });
}

test('a builder who takes orders gets paid and the building appears', () => {
  const s = G.newGame({ trade: 'builder', seed: 5 });
  const b = mine(s);
  const order = G.activeOrders(s)[0];
  const plot = G.validPlots(s, 'cottage')[0];
  const coin0 = s.player.coin;
  assert.ok(G.playerAcceptOrder(s, order.id, b.id, plot.x, plot.y).ok);
  assert.equal(s.player.coin, coin0 + order.deposit);
  for (let i = 0; i < 10 && order.status !== 'done'; i++) G.endDay(s);
  assert.equal(order.status, 'done');
  const built = s.buildings.find((x) => x.x === plot.x && x.y === plot.y);
  assert.equal(built.status, 'built');
  assert.equal(G.housing(s), 20);
});

test('when the miner stops working, stone runs short and its price climbs', () => {
  const s = G.newGame({ trade: 'miner', seed: 9 });
  while (mine(s).workers) G.fire(s, mine(s).id);
  run(s, 20);
  const stone = s.market.goods.stone;
  assert.ok(stone.price > G.GOODS.stone.base * 1.5, `stone price only ${stone.price}`);
  assert.ok(s.market.notes.some((n) => n.good === 'stone' && n.pct > 0));
});

test('placement rules: no roads, no taken plots, nothing outside the town edge', () => {
  const s = G.newGame({ trade: 'builder', seed: 1 });
  assert.equal(G.canPlaceBuilding(s, 'cottage', 12, 13).ok, false); // road
  assert.equal(G.canPlaceBuilding(s, 'cottage', 13, 10).ok, false); // starting cottage
  assert.equal(G.canPlaceBuilding(s, 'cottage', 2, 2).ok, false); // outside
  assert.equal(G.canPlaceBuilding(s, 'cottage', 17, 16).ok, true);
});

test('hiring needs a free work station and someone looking for work', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 1 });
  const b = mine(s);
  while (G.hire(s, b.id).ok);
  assert.ok(b.workers <= G.workerSlots(b));
  assert.equal(G.hire(s, b.id).ok, false);
});

test('furnishing: items cost materials, block their cells, and change stats', () => {
  const s = G.newGame({ trade: 'woodworker', seed: 1 });
  const b = mine(s);
  const slots = G.workerSlots(b);
  const coin = s.player.coin;
  const spot = findSpot(b, 'station');
  assert.ok(G.placeInteriorItem(s, b.id, 'station', spot.x, spot.y, spot.rot).ok);
  assert.equal(G.workerSlots(b), slots + 2);
  assert.ok(s.player.coin < coin);
  assert.equal(G.placeInteriorItem(s, b.id, 'chest', spot.x, spot.y, 0).ok, false);
  const item = b.interior.items.at(-1);
  assert.ok(G.removeInteriorItem(s, b.id, item.id).ok);
  assert.equal(b.stock.plank, 4);
  assert.equal(b.stock.block, 2);
});

test('you cannot remove a station your workers are using', () => {
  const s = G.newGame({ trade: 'woodworker', seed: 1 });
  const b = mine(s);
  const station = b.interior.items.find((i) => i.type === 'station');
  assert.equal(G.removeInteriorItem(s, b.id, station.id).ok, false);
});

test('owning a second building unlocks at the configured net worth', () => {
  const s = G.newGame({ trade: 'lumber', seed: 2 });
  const plot = G.validPlots(s, 'workshop')[0];
  assert.equal(G.commissionWorkshop(s, 'woodworker', plot.x, plot.y).ok, false);
  s.player.coin = G.CONFIG.ownershipUnlocks[0];
  assert.ok(G.commissionWorkshop(s, 'woodworker', plot.x, plot.y).ok);
  for (let i = 0; i < 40 && G.playerBusinesses(s).length < 2; i++) G.endDay(s);
  assert.equal(G.playerBusinesses(s).length, 2);
  assert.equal(G.playerBusinesses(s)[1].trade, 'woodworker');
});

function findSpot(b, type, grid = b.interior) {
  for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) for (const rot of [0, 1]) {
    if (G.canPlaceItem(grid, type, x, y, rot)) return { x, y, rot };
  }
  throw new Error('no room');
}

// ---------- The quarry ----------

test('the miner crew list stays in step with hiring and letting go', () => {
  const s = G.newGame({ trade: 'miner', seed: 4 });
  const b = mine(s);
  assert.equal(b.crew.length, b.workers);
  assert.ok(G.hire(s, b.id).ok);
  assert.equal(b.workers, G.workerSlots(b));
  assert.match(G.hire(s, b.id).reason, /pit/);
  assert.equal(b.crew.length, b.workers);
  const id = b.crew[0].id;
  assert.ok(G.fire(s, b.id, id).ok);
  assert.ok(!b.crew.some((w) => w.id === id));
  assert.equal(b.crew.length, b.workers);
});

test('digging deeper reaches a new layer with better stone', () => {
  const s = G.newGame({ trade: 'miner', seed: 6 });
  const b = mine(s);
  const coin = s.player.coin;
  assert.ok(G.quarryDig(s, b.id).ok);
  assert.equal(s.player.coin, coin - G.QUARRY.layers[1].digCost);
  for (const w of b.crew) G.quarryJob(s, b.id, w.id, 'dig');
  for (let i = 0; i < 40 && b.quarry.layer === 0; i++) G.endDay(s);
  assert.equal(b.quarry.layer, 1);
  assert.equal(b.quarry.face, 1);
  run(s, 15);
  assert.ok(G.quarryFace(s, b.id, 0).ok);
  assert.equal(G.quarryFace(s, b.id, 2).ok, false);
});

test('miners gain skill and morale follows pay', () => {
  const s = G.newGame({ trade: 'miner', seed: 8 });
  const b = mine(s);
  G.quarryPay(s, b.id, 'good');
  run(s, 25);
  for (const w of b.crew) assert.ok(w.xp >= 20);
  for (const w of b.crew) assert.ok(w.morale > G.QUARRY.startMorale);
  G.quarryPay(s, b.id, 'low');
  run(s, 10);
  for (const w of b.crew) assert.ok(w.morale < 60);
});

test('contracts: taking one holds stone back from sale and pays on delivery', () => {
  const s = G.newGame({ trade: 'miner', seed: 10 });
  const b = mine(s);
  const isOrder = (x) => x.status === 'offer' && x.good === 'stone' && x.kind !== 'contract';
  for (let i = 0; i < 40 && !s.contracts.some(isOrder); i++) G.endDay(s);
  const c = s.contracts.find(isOrder);
  assert.ok(c, 'no rough stone offer appeared');
  assert.ok(G.contractAccept(s, c.id).ok);
  const rep = s.player.reputation;
  for (let i = 0; i < c.days && c.status === 'active'; i++) G.endDay(s);
  assert.equal(c.status, 'done');
  assert.ok(s.player.reputation > rep);
});

test('version 1 saves load and get a quarry', () => {
  const s = G.newGame({ trade: 'miner', seed: 2 });
  const old = JSON.parse(G.saveToJson(s));
  old.version = 1;
  delete old.contracts;
  delete old.player.reputation;
  delete old.market.goods.goodstone;
  delete old.market.goods.finestone;
  for (const b of old.businesses) { delete b.quarry; delete b.crew; }
  const loaded = G.loadFromJson(JSON.stringify(old));
  assert.equal(loaded.version, G.SAVE_VERSION);
  assert.ok(mine(loaded).quarry);
  run(loaded, 5);
});

test('every resource and coin amount stays a whole number', () => {
  for (const trade of G.TRADE_ORDER) {
    const s = G.newGame({ trade, seed: 21 });
    for (let d = 0; d < 60; d++) {
      for (const c of s.contracts.filter((x) => x.status === 'offer')) G.contractAccept(s, c.id);
      G.endDay(s);
      for (const b of s.businesses) for (const [g, q] of Object.entries(b.stock)) assert.ok(Number.isInteger(q), `${trade} day ${d}: ${b.name} has ${q} ${g}`);
      for (const [g, m] of Object.entries(s.market.goods)) assert.ok(Number.isInteger(m.stock), `${trade} day ${d}: market has ${m.stock} ${g}`);
      for (const b of s.businesses) if (b.quarry) for (const n of b.quarry.left) assert.ok(Number.isInteger(n));
      assert.ok(Number.isInteger(s.player.coin), `${trade} day ${d}: player coin ${s.player.coin}`);
      for (const b of s.businesses) assert.ok(Number.isInteger(b.coin) && Number.isInteger(b.wagesOwed), `${trade} day ${d}: ${b.name} coin ${b.coin}`);
      for (const [g, m] of Object.entries(s.market.goods)) assert.ok(Number.isInteger(m.price) && Number.isInteger(G.sellPrice(s, g, s.businesses[0])), `${trade} day ${d}: ${g} price ${m.price}`);
      for (const b of s.businesses) for (const l of b.ledger.last) assert.ok(Number.isInteger(l.amount), `${trade} day ${d}: ledger ${l.label} ${l.amount}`);
    }
  }
});

test('selling pays at least 1 coin less than buying', () => {
  const s = G.newGame({ trade: 'miner', seed: 3 });
  const b = mine(s);
  for (let i = 0; i < 40; i++) {
    G.endDay(s);
    for (const g of G.GOOD_ORDER) assert.ok(G.sellPrice(s, g, b) <= s.market.goods[g].price - 1, `${g} sells for ${G.sellPrice(s, g, b)} but costs ${s.market.goods[g].price}`);
  }
});

// ---------- The quarry's building and pit ----------

test('a quarry has a building and a pit, and the pit sets the crew size', () => {
  const s = G.newGame({ trade: 'miner', seed: 11 });
  const b = mine(s);
  assert.deepEqual([b.interior.w, b.interior.h], G.BUILDING_TYPES.quarry.interior);
  assert.deepEqual([b.pit.w, b.pit.h], G.BUILDING_TYPES.quarry.pit);
  assert.ok(!b.interior.items.some((i) => i.type === 'station'));
  assert.equal(G.workerSlots(b), Math.floor((b.pit.w * b.pit.h) / G.QUARRY.pitTilesPerMiner));
  const floor = findSpot(b, 'station');
  assert.equal(G.placeInteriorItem(s, b.id, 'station', floor.x, floor.y, floor.rot).ok, false);
  const spot = findSpot(b, 'winch', b.pit);
  const before = G.quarry.forecast(s, b);
  assert.ok(G.placeInteriorItem(s, b.id, 'winch', spot.x, spot.y, 0).ok);
  assert.equal(b.pit.items.filter((i) => i.type === 'winch').length, 2);
  assert.ok(G.quarry.forecast(s, b).stone > before.stone);
});

test('expanding the pit is a builder order and makes room for more miners', () => {
  const s = G.newGame({ trade: 'miner', seed: 12 });
  const b = mine(s);
  const slots = G.workerSlots(b);
  const coin = s.player.coin;
  const r = G.requestExpansion(s, b.id, 'pit', 'x');
  assert.ok(r.ok, r.reason);
  assert.equal(G.requestExpansion(s, b.id, 'pit', 'y').ok, false, 'one extension at a time');
  for (let i = 0; i < 30 && r.order.status !== 'done'; i++) G.endDay(s);
  assert.equal(r.order.status, 'done');
  assert.equal(b.pit.w, G.BUILDING_TYPES.quarry.pit[0] + 1);
  assert.ok(G.workerSlots(b) > slots);
  assert.ok(s.player.coin < coin + 2000);
  const building = s.buildings.find((x) => x.id === b.buildingId);
  assert.equal(building.status, 'built');
});

test('the shop floor grows by builder order and brings more customers', () => {
  const s = G.newGame({ trade: 'miner', seed: 13 });
  const b = mine(s);
  const e = G.customersExpected(b);
  const r = G.requestExpansion(s, b.id, 'floor', 'y');
  assert.ok(r.ok, r.reason);
  for (let i = 0; i < 30 && r.order.status !== 'done'; i++) G.endDay(s);
  assert.equal(r.order.status, 'done');
  assert.equal(b.interior.h, G.BUILDING_TYPES.quarry.interior[1] + 1);
  assert.ok(G.customersExpected(b) > e);
});

test('the market trades only Rough stone; customers buy Good stone at the shop for full price', () => {
  const s = G.newGame({ trade: 'miner', seed: 14 });
  const b = mine(s);
  b.stock.goodstone = 30;
  assert.equal(G.sell(s, b.id, 'goodstone', 5).ok, false);
  const coin = s.player.coin;
  G.endDay(s);
  assert.ok(b.lastReport.customers.served > 0, 'no customer bought Good stone');
  assert.ok(b.ledger.last.some((l) => l.label === 'Shop customers' && l.amount > 0));
  assert.ok(s.player.coin > coin - 100);
});

test('a stoneworker buys Good stone from the quarry shop, which gets paid', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 15 });
  const sw = mine(s);
  const q = s.businesses.find((x) => x.trade === 'miner');
  q.stock.goodstone = 10;
  const qCoin = q.coin;
  const r = G.buy(s, sw.id, 'goodstone', 4);
  assert.ok(r.ok);
  assert.equal(sw.stock.goodstone, 4);
  assert.equal(q.stock.goodstone, 6);
  assert.ok(q.coin > qCoin);
});

test('version 2 saves get a quarry building and pit', () => {
  const s = G.newGame({ trade: 'miner', seed: 16 });
  const old = JSON.parse(G.saveToJson(s));
  old.version = 2;
  for (const b of old.businesses) {
    if (b.trade !== 'miner') continue;
    delete b.pit;
    b.interior = { w: 6, h: 6, items: [{ id: 900, type: 'station', x: 0, y: 0, rot: 0 }, { id: 901, type: 'rack', x: 0, y: 2, rot: 0 }] };
  }
  const loaded = G.loadFromJson(JSON.stringify(old));
  const b = mine(loaded);
  assert.ok(b.pit);
  assert.ok(G.workerSlots(b) >= b.workers);
  assert.ok(b.interior.items.some((i) => i.type === 'rack'));
  run(loaded, 5);
});

// ---------- Wear, danger, seasons and upgrades ----------

test('tools wear down, blunt tools dig less, and mending restores them', () => {
  const s = G.newGame({ trade: 'miner', seed: 21 });
  const b = mine(s);
  run(s, 3);
  assert.ok(b.quarry.tools < 100);
  const sharp = G.quarry.forecast(s, b).stone;
  b.quarry.tools = 10;
  assert.ok(G.quarry.forecast(s, b).stone < sharp * 0.8);
  const coin = s.player.coin;
  assert.ok(G.quarryMend(s, b.id).ok);
  assert.equal(b.quarry.tools, 100);
  assert.ok(s.player.coin < coin);
});

test('rotten shoring brings cave-ins that hurt miners; shoring uses logs', () => {
  const s = G.newGame({ trade: 'miner', seed: 22 });
  const b = mine(s);
  b.quarry.layer = 3;
  let hurt = null;
  for (let i = 0; i < 80 && !hurt; i++) {
    b.quarry.supports = 0;
    G.endDay(s);
    hurt = b.crew.find((w) => w.hurt);
  }
  assert.ok(hurt, 'no cave-in in 80 days with no shoring');
  assert.ok(s.log.some((l) => l.text.startsWith('Cave-in')));
  const fc = G.quarry.forecast(s, b).stone;
  hurt.hurt = 0;
  assert.ok(G.quarry.forecast(s, b).stone > fc, 'a hurt miner should not dig');
  b.quarry.supports = 30;
  assert.ok(G.quarryShore(s, b.id).ok);
  assert.equal(b.quarry.supports, 100);
  assert.equal(G.quarry.caveChance(b.quarry), 0);
});

test('spring rain floods the deepest layer and pumps drain it', () => {
  const s = G.newGame({ trade: 'miner', seed: 23 });
  const b = mine(s);
  b.quarry.layer = 1;
  b.quarry.face = 1;
  run(s, 10);
  assert.ok(b.quarry.water > 20, `water only ${b.quarry.water}`);
  assert.ok(G.quarry.waterMult(b.quarry) < 1);
  for (let i = 0; i < 2; i++) {
    const spot = findSpot(b, 'pump', b.pit);
    assert.ok(G.placeInteriorItem(s, b.id, 'pump', spot.x, spot.y, 0).ok);
  }
  const w = b.quarry.water;
  run(s, 3);
  assert.ok(b.quarry.water < w);
});

test('winter slows the quarry and summer speeds it up', () => {
  const s = G.newGame({ trade: 'miner', seed: 24 });
  const b = mine(s);
  const at = (day) => { s.day = day; return G.quarry.forecast(s, b).stone + G.quarry.forecast(s, b).goodstone; };
  const spring = at(1);
  assert.ok(at(31) > spring, 'summer');
  assert.ok(at(91) < spring, 'winter');
});

test('sorting tables turn more rough stone into better grades', () => {
  const s = G.newGame({ trade: 'miner', seed: 25 });
  const b = mine(s);
  const before = G.quarry.forecast(s, b).goodstone;
  const spot = findSpot(b, 'sorter', b.pit);
  assert.ok(G.placeInteriorItem(s, b.id, 'sorter', spot.x, spot.y, spot.rot).ok);
  assert.ok(G.quarry.forecast(s, b).goodstone > before);
});

test('version 3 saves get tools, shoring and water', () => {
  const s = G.newGame({ trade: 'miner', seed: 26 });
  const old = JSON.parse(G.saveToJson(s));
  old.version = 3;
  for (const b of old.businesses) if (b.quarry) { delete b.quarry.tools; delete b.quarry.supports; delete b.quarry.water; delete b.autoCare; }
  const loaded = G.loadFromJson(JSON.stringify(old));
  assert.equal(mine(loaded).quarry.tools, 100);
  run(loaded, 5);
});

test('furnishing with nothing in stock buys the materials and leaves stock whole (bug report 2026-12-08)', () => {
  const s = G.newGame({ trade: 'miner', seed: 31 });
  const b = mine(s);
  const spot = findSpot(b, 'sorter', b.pit);
  assert.ok(G.placeInteriorItem(s, b.id, 'sorter', spot.x, spot.y, spot.rot).ok);
  for (const [g, q] of Object.entries(b.stock)) assert.ok(Number.isInteger(q), `${g} is ${q}`);
  G.endDay(s);
  assert.ok(Object.values(b.lastReport.made).reduce((a, n) => a + n, 0) > 0, 'the quarry made nothing');
  assert.ok(Number.isFinite(G.netWorth(s)));
});

test('saves with broken stock are repaired on load', () => {
  const s = G.newGame({ trade: 'miner', seed: 32 });
  const old = JSON.parse(G.saveToJson(s));
  old.businesses.find((x) => x.trade === 'miner').stock = { plank: null, block: null };
  const loaded = G.loadFromJson(JSON.stringify(old));
  assert.equal(mine(loaded).stock.plank, 0);
});

test('contracts ask for a weekly share for 2 or 4 seasons and pay each week', () => {
  const s = G.newGame({ trade: 'miner', seed: 41 });
  const b = mine(s);
  const want = (x) => x.status === 'offer' && x.kind === 'contract' && x.good === 'stone';
  for (let i = 0; i < 60 && !s.contracts.some(want); i++) G.endDay(s);
  const c = s.contracts.find(want);
  assert.ok(c, 'no Rough stone contract offered');
  assert.ok([2, 4].includes(c.seasons));
  assert.ok(G.contractAccept(s, c.id).ok);
  let paid = 0;
  for (let i = 0; i < 7; i++) { G.endDay(s); for (const l of b.ledger.last) if (l.label === 'Contract (weekly)') paid += l.amount; }
  assert.equal(c.week, 1);
  assert.equal(paid, c.payWeek, 'a full week should be paid in full');
  assert.equal(c.weekDelivered, 0);
});

test('short weeks cost reputation and too many cancel the contract', () => {
  const s = G.newGame({ trade: 'miner', seed: 42 });
  const b = mine(s);
  const want = (x) => x.status === 'offer' && x.kind === 'contract';
  for (let i = 0; i < 60 && !s.contracts.some(want); i++) G.endDay(s);
  const c = s.contracts.find(want);
  assert.ok(G.contractAccept(s, c.id).ok);
  while (b.workers) G.fire(s, b.id);
  b.stock = {};
  const rep = s.player.reputation;
  for (let i = 0; i < 7 * c.weeks && c.status === 'active'; i++) { b.stock[c.good] = 0; G.endDay(s); }
  assert.equal(c.status, 'failed');
  assert.ok(s.player.reputation < rep);
});

// ---------- Shop layout ----------

test('shop layout: shelves by a counter beat shelves far away, back-wall signs do nothing', () => {
  const s = G.newGame({ trade: 'miner', seed: 51 });
  const b = mine(s);
  b.interior.w = 6; b.interior.h = 6; b.interior.doorY = 2;
  b.interior.items = [{ id: 901, type: 'counter', x: 0, y: 4, rot: 0 }];
  const near = { id: 902, type: 'shelf', x: 1, y: 3, rot: 0 };
  const far = { id: 903, type: 'shelf', x: 5, y: 0, rot: 0 };
  const backSign = { id: 904, type: 'sign', x: 3, y: 0, rot: 0 };
  b.interior.items.push(near, far, backSign);
  const L = G.shopLayout(b.interior);
  assert.ok(L.items[902].value > G.INTERIOR_ITEMS.shelf.appeal);
  assert.ok(L.items[903].value < G.INTERIOR_ITEMS.shelf.appeal);
  assert.equal(L.items[904].value, 0);
});

test('shop layout: a blocked door means no customers, no counter means few, crowding hurts', () => {
  const s = G.newGame({ trade: 'miner', seed: 52 });
  const b = mine(s);
  const base = G.customersExpected(b);
  const counter = b.interior.items.find((i) => i.type === 'counter');
  b.interior.items = b.interior.items.filter((i) => i !== counter);
  assert.ok(G.customersExpected(b) < base * 0.5, 'no counter');
  b.interior.items.push(counter);
  // Fill the floor with chests: crowded.
  let id = 950;
  for (let y = 0; y < b.interior.h; y++) for (let x = 0; x < b.interior.w; x++) {
    if (G.canPlaceItem(b.interior, 'chest', x, y, 0) && !(y === b.interior.h - 2)) b.interior.items.push({ id: id++, type: 'chest', x, y, rot: 0 });
  }
  assert.ok(G.customersExpected(b) < base, 'crowded');
  // The door cell cannot be built on.
  const d = G.doorCell(b.interior);
  assert.equal(G.canPlaceItem(b.interior, 'chest', d.x, d.y, 0), false);
});

test('the door can move along the front row, and old saves get one', () => {
  const s = G.newGame({ trade: 'miner', seed: 53 });
  const b = mine(s);
  assert.ok(G.moveDoor(s, b.id, 3).ok);
  assert.deepEqual(G.doorCell(b.interior), { x: 0, y: 3 });
  assert.equal(G.moveDoor(s, b.id, 0).ok, false, 'the sign is there');
  const old = JSON.parse(G.saveToJson(s));
  old.version = 4;
  for (const x of old.businesses) delete x.interior.doorY;
  const loaded = G.loadFromJson(JSON.stringify(old));
  for (const x of loaded.businesses) assert.ok(x.interior.doorY != null && x.interior.doorX == null);
});

test('claims: buy one, open pits (each dearer), send miners, and stone arrives by cart', () => {
  const s = G.newGame({ trade: 'miner', seed: 61 });
  const b = mine(s);
  s.player.coin = 5000;
  b.rank = 2;
  const slots = G.workerSlots(b);
  const far = s.claims.find((c) => c.travel === 2);
  assert.ok(G.claimBuy(s, b.id, far.id).ok);
  assert.equal(G.workerSlots(b), slots + G.CLAIMS.minersPerPit);
  assert.equal(G.claimBuy(s, b.id, far.id).ok, false, 'already owned');
  const c1 = G.claims.pitCost(far);
  assert.ok(G.claimPit(s, b.id, far.id).ok);
  assert.equal(G.claims.pitCost(far), Math.round(c1 * G.CLAIMS.pitGrowth));
  // Send the whole crew out there.
  for (const w of b.crew) assert.ok(G.quarrySite(s, b.id, w.id, far.id).ok);
  assert.equal(G.quarry.crewAt(b, null), 0);
  const before = (b.stock.stone || 0) + (b.stock.goodstone || 0) + (b.stock.finestone || 0);
  const left = G.claims.stoneLeft(far);
  run(s, 1);
  const road = G.quarry.onTheRoad(b);
  assert.ok(road.stone + road.goodstone + road.finestone > 0, 'stone is on the road');
  assert.ok(G.claims.stoneLeft(far) < left, 'the claim is being dug');
  const homeLeft = b.quarry.left[0];
  run(s, 2);
  assert.equal(b.quarry.left[0], homeLeft, 'the town pit is untouched');
  const after = (b.stock.stone || 0) + (b.stock.goodstone || 0) + (b.stock.finestone || 0);
  const unloaded = Object.values(b.lastReport.made).reduce((x, y) => x + y, 0);
  assert.ok(after > before || unloaded > 0, 'the first cart came in');
});

test('claims: hiring fills claim pits, digging deeper works per site, the map keeps claim plots free', () => {
  const s = G.newGame({ trade: 'miner', seed: 62 });
  const b = mine(s);
  s.player.coin = 5000;
  b.rank = 2;
  s.town.population = 60;
  const c = s.claims[0];
  G.claimBuy(s, b.id, c.id);
  while (G.hire(s, b.id).ok);
  assert.equal(G.quarry.crewAt(b, c.id), G.CLAIMS.minersPerPit);
  assert.ok(G.quarryDig(s, b.id, c.id).ok);
  assert.ok(c.dig && !b.quarry.dig);
  const w = b.crew.find((x) => x.site === c.id);
  assert.ok(G.quarryJob(s, b.id, w.id, 'dig').ok);
  const homeW = b.crew.find((x) => x.site == null);
  assert.equal(G.quarryJob(s, b.id, homeW.id, 'dig').ok, false, 'no dig in the town pit');
  assert.equal(G.canPlaceBuilding(s, 'cottage', c.x, c.y).ok, false);
});

test('claims: a quarry run by someone else buys claims, and old saves get claims', () => {
  const s = G.newGame({ trade: 'woodworker', seed: 63 });
  const q = s.businesses.find((b) => b.quarry);
  q.coin = 5000;
  run(s, 7 * 20);
  const theirs = s.claims.filter((c) => c.owner === q.id);
  assert.ok(theirs.length > 0, 'the NPC quarry bought a claim');
  const fresh = G.newGame({ trade: 'woodworker', seed: 63 }).claims;
  assert.ok(theirs.some((c) => G.claims.stoneLeft(c) < G.claims.stoneLeft(fresh.find((f) => f.id === c.id))), 'and digs it');
  const old = JSON.parse(G.saveToJson(G.newGame({ trade: 'miner', seed: 64 })));
  old.version = 5;
  delete old.claims;
  const loaded = G.loadFromJson(JSON.stringify(old));
  assert.equal(loaded.claims.length, G.CLAIMS.sites.length);
});

test('claims are 2x2 on the map, and they wear, flood and take pumps like the town pit', () => {
  const s = G.newGame({ trade: 'miner', seed: 65 });
  const b = mine(s);
  s.player.coin = 5000;
  b.rank = 2;
  const c = s.claims[0];
  assert.equal(G.claims.at(s, c.x + 1, c.y + 1), c);
  assert.equal(G.canPlaceBuilding(s, 'cottage', c.x + 1, c.y + 1).ok, false);
  G.claimBuy(s, b.id, c.id);
  for (const w of b.crew) G.quarrySite(s, b.id, w.id, c.id);
  c.layer = 1;
  c.face = 1;
  run(s, 10);
  assert.ok(c.supports < 100, 'shoring rots');
  assert.ok(c.water > 0, 'spring rain floods the claim');
  assert.ok(G.quarry.waterMult(c, 1) < 1);
  assert.ok(G.quarryShore(s, b.id, c.id).ok);
  assert.equal(c.supports, 100);
  assert.ok(G.claimPump(s, b.id, c.id).ok);
  assert.equal(c.pumps, 1);
  // Weak shoring can bring the claim's walls down on its own crew.
  c.supports = 0;
  c.layer = 3;
  c.face = 3;
  let caved = false;
  for (let i = 0; i < 60 && !caved; i++) { c.supports = 0; G.endDay(s); caved = s.log.some((l) => l.text.startsWith(`Cave-in at ${c.name}`)); }
  assert.ok(caved);
  const old = JSON.parse(G.saveToJson(s));
  old.version = 6;
  for (const x of old.claims) { x.x = 27; delete x.supports; delete x.water; delete x.pumps; }
  const loaded = G.loadFromJson(JSON.stringify(old));
  assert.equal(loaded.claims[0].x, G.CLAIMS.sites[0].x);
  assert.equal(loaded.claims[1].water, 0);
});

test('ranks: earned at week end, claims need rank 2, and the lord takes a weekly royalty', () => {
  const s = G.newGame({ trade: 'miner', seed: 71 });
  const b = mine(s);
  assert.equal(b.rank, 1);
  assert.ok(s.businesses.filter((x) => x.owner === 'npc').every((x) => x.rank === G.RANKS.npcStartRank));
  assert.ok(G.claimBuy(s, b.id, s.claims[0].id).ok, 'rank 1 may own one claim');
  assert.equal(G.claimBuy(s, b.id, s.claims[1].id).ok, false, 'but not a second');
  s.player.coin += 1000;
  assert.ok(G.claimPit(s, b.id, s.claims[0].id).ok, 'pits inside it are fine');
  s.claims[0].pits = 1;
  // A second quarry needs rank 2; a first workshop in a new trade does not.
  assert.ok(G.sameTradeBlock(s, 'miner'));
  assert.equal(G.sameTradeBlock(s, 'woodworker'), null);
  // A week: the royalty shows on the ledger.
  run(s, 7);
  const roy = b.ledger.last.find((l) => l.label === "Lord's royalty");
  assert.equal(roy.amount, -(G.RANKS.royalty[0] + G.RANKS.royaltyPerClaim + G.RANKS.royaltyPerPit));
  // Rich and a season in business: rank 2 at the next week end.
  s.player.coin = 5000;
  run(s, 28);
  assert.equal(b.rank, 2);
  assert.equal(G.sameTradeBlock(s, 'miner'), null, 'rank 2 may own a second quarry');
  assert.ok(G.claimBuy(s, b.id, s.claims[1].id).ok, 'and buy more claims');
  s.claims[1].owner = null;
  assert.equal(G.ranks.royalty(b, s), G.RANKS.royalty[1] + G.RANKS.royaltyPerClaim + G.RANKS.royaltyPerPit);
  // Rank 3 needs a claim worked for a season and reputation too.
  const p = G.ranks.progress(s, b);
  assert.equal(p.next, 3);
  assert.ok(p.items.some((i) => i.text.startsWith('A claim worked') && !i.ok));
});

test('ranks: buying in depends on the top owner in that trade, and never past rank 3', () => {
  const s = G.newGame({ trade: 'miner', seed: 72 });
  const b = mine(s);
  s.player.coin = 20000;
  // No other miner in town: nobody to buy in from.
  assert.equal(G.buyRank(s, b.id).ok, false);
  // Pretend another quarry owner exists at rank 3, then 4, then 5.
  const other = { ...s.businesses.find((x) => x.owner === 'npc'), id: 999, trade: 'miner', owner: 'npc', rank: 3 };
  s.businesses.push(other);
  assert.ok(G.buyRank(s, b.id).ok);
  assert.equal(b.rank, 2);
  assert.equal(s.player.coin, 20000 - G.RANKS.buyPrice[2]);
  other.rank = 4;
  assert.equal(G.buyRank(s, b.id).ok, false, 'top rank 4 still only allows rank 2');
  other.rank = 5;
  assert.ok(G.buyRank(s, b.id).ok);
  assert.equal(b.rank, 3);
  assert.equal(G.buyRank(s, b.id).ok, false, 'rank 4 and up are earned only');
  // Old saves get ranks.
  const old = JSON.parse(G.saveToJson(G.newGame({ trade: 'miner', seed: 73 })));
  old.version = 8;
  for (const x of old.businesses) { delete x.rank; delete x.since; }
  const loaded = G.loadFromJson(JSON.stringify(old));
  assert.ok(loaded.businesses.every((x) => x.rank >= 1 && x.since === 1));
});

test('net worth counts furniture and extensions at half cost, less wages owed', () => {
  const s = G.newGame({ trade: 'miner', seed: 81 });
  const b = mine(s);
  const base = G.netWorth(s);
  assert.ok(base > s.player.coin, 'starting furniture counts');
  b.builtValue = 200;
  assert.equal(G.netWorth(s), base + 100);
  b.wagesOwed = 30;
  assert.equal(G.netWorth(s), base + 70);
  // Old saves get an estimate for extensions they already built.
  const old = JSON.parse(G.saveToJson(s));
  old.version = 9;
  for (const x of old.businesses) delete x.builtValue;
  old.businesses.find((x) => x.id === b.id).pit.w += 1;
  const loaded = G.loadFromJson(JSON.stringify(old));
  assert.ok(loaded.businesses.find((x) => x.id === b.id).builtValue > 0);
});

test('masons cut graded blocks from graded stone, leaving rubble; skill cuts cracks', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 91 });
  const b = mine(s);
  assert.equal(b.crew.length, b.workers);
  assert.ok(b.crew.every((w) => w.kind === 'mason'));
  b.autoBuy = false;
  b.autoSell = false;
  b.plan = { block: 2, goodblock: 1 };
  b.stock = { stone: 4, goodstone: 2 };
  G.endDay(s);
  const made = b.lastReport.made;
  const blocks = (made.block || 0) + (made.goodblock || 0) + (made.fineblock || 0);
  assert.ok(b.stock.rubble > 0, 'offcuts become rubble');
  assert.equal(b.stock.stone || 0, 0);
  assert.equal(b.stock.goodstone || 0, 0);
  assert.equal(blocks + (b.lastReport.cracked || 0), 3);
  assert.equal(b.cut.block + b.cut.goodblock + b.cut.fineblock, blocks);
  // A master cracks far fewer cuts than a novice.
  const nov = { kind: 'mason', xp: 0, morale: 60 };
  const mas = { kind: 'mason', xp: 200, morale: 60 };
  assert.ok(G.mason.odds({ crew: [mas] }, 'fineblock').crack < G.mason.odds({ crew: [nov] }, 'fineblock').crack / 4);
  // Better blocks are not traded at the market.
  b.stock.goodblock = 3;
  assert.equal(G.sell(s, b.id, 'goodblock', 1).ok, false);
});

test('mason ranks ask for good blocks cut and a skilled crew', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 92 });
  const b = mine(s);
  assert.equal(G.ranks.name(b), 'Rough-hewer');
  b.rank = 2;
  const p = G.ranks.progress(s, b);
  assert.ok(p.items.some((i) => i.text.includes('Block (Good)')));
  assert.ok(p.items.some((i) => i.text.includes('skilled mason')));
  assert.ok(!p.items.some((i) => i.text.includes('claim')));
});

test('version 10 saves give masons a crew and new block goods', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 93 });
  const old = JSON.parse(G.saveToJson(s));
  old.version = 10;
  for (const g of ['goodblock', 'fineblock', 'rubble']) delete old.market.goods[g];
  const ob = old.businesses.find((x) => x.trade === 'stoneworker' && x.owner === 'player');
  delete ob.crew; delete ob.cut; ob.plan = { block: 2, block2: 2 };
  const loaded = G.loadFromJson(JSON.stringify(old));
  const nb = loaded.businesses.find((x) => x.id === ob.id);
  assert.equal(nb.crew.length, nb.workers);
  assert.equal(nb.plan.goodblock, 1);
  assert.equal(nb.plan.block2, undefined);
  assert.ok(loaded.market.goods.rubble);
  run(loaded, 3);
});

test('a mason has a shop and a work yard: benches set the crew size, saw pits and frames help', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 94 });
  const b = mine(s);
  s.player.coin = 2000;
  assert.ok(b.pit, 'the yard');
  assert.ok(!b.interior.items.some((i) => i.type === 'station'), 'the shop has no stations');
  assert.equal(G.workerSlots(b), 2 * b.pit.items.filter((i) => i.type === 'bench').length);
  assert.equal(G.placeInteriorItem(s, b.id, 'station', 2, 1).ok, false);
  assert.equal(G.placeInteriorItem(s, b.id, 'winch', 0, 2).ok, false, 'winches are for quarries');
  const cap = G.mason.capacity(b);
  const crack = G.mason.odds(b, 'goodblock').crack;
  const free = (type) => { for (let y = 0; y < b.pit.h; y++) for (let x = 0; x < b.pit.w; x++) if (G.canPlaceItem(b.pit, type, x, y, 0)) return [x, y]; return null; };
  assert.ok(G.placeInteriorItem(s, b.id, 'sawpit', ...free('sawpit')).ok);
  assert.ok(G.placeInteriorItem(s, b.id, 'frame', ...free('frame')).ok);
  assert.ok(G.mason.capacity(b) >= cap);
  assert.ok(G.mason.labor(b, b.crew[0]) > 0);
  assert.ok(G.mason.odds(b, 'goodblock').crack < crack);
  const slots = G.workerSlots(b);
  assert.ok(G.placeInteriorItem(s, b.id, 'bench', ...free('bench')).ok);
  assert.equal(G.workerSlots(b), slots + 2);
});

test('version 11 masons move from shop stations to a yard', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 95 });
  const old = JSON.parse(G.saveToJson(s));
  old.version = 11;
  const ob = old.businesses.find((x) => x.trade === 'stoneworker' && x.owner === 'player');
  delete ob.pit;
  ob.interior.items.push({ id: 9999, type: 'station', x: 2, y: 1, rot: 0 });
  const loaded = G.loadFromJson(JSON.stringify(old));
  const nb = loaded.businesses.find((x) => x.id === ob.id);
  assert.ok(nb.pit.items.some((i) => i.type === 'bench'));
  assert.ok(!nb.interior.items.some((i) => i.type === 'station'));
  assert.ok(G.workerSlots(nb) >= nb.workers);
  run(loaded, 3);
});

test('mason tools wear, can be mended and upgraded; Fine blocks need good tools', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 96 });
  const b = mine(s);
  s.player.coin = 3000;
  b.autoBuy = false;
  b.plan = { fineblock: 1 };
  b.stock = { finestone: 4 };
  G.endDay(s);
  assert.equal(b.stock.finestone, 4, 'common tools cannot cut Fine');
  assert.match(b.lastReport.note, /good tools/);
  assert.ok(G.masonTools(s, b.id, 'good').ok);
  assert.equal(G.masonTools(s, b.id, 'common').ok, false);
  G.endDay(s);
  assert.ok(b.stock.finestone < 4, 'good tools cut Fine');
  b.plan = { block: 4 };
  b.stock = { stone: 200 };
  for (let i = 0; i < 20; i++) { b.stock.stone = 50; G.endDay(s); }
  assert.ok(b.tools.cond < 100);
  const slow = G.mason.capacity(b);
  b.tools.cond = 10;
  assert.ok(G.mason.capacity(b) <= slow);
  assert.ok(G.masonMend(s, b.id).ok);
  assert.equal(b.tools.cond, 100);
});

test('benches upgrade, skilled masons cost more, and stone deliveries arrive weekly', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 97 });
  const b = mine(s);
  s.player.coin = 3000;
  const bench = b.pit.items.find((i) => i.type === 'bench');
  const cap = G.mason.capacity(b);
  assert.ok(G.masonBench(s, b.id, bench.id).ok);
  assert.equal(bench.tier, 1);
  assert.ok(G.mason.capacity(b) >= cap);
  // Wages rise with skill.
  const w0 = G.quarry.dailyWage(b);
  b.crew[0].xp = 200;
  assert.ok(G.quarry.dailyWage(b) > w0);
  // Deliveries: first load now, then every week end.
  b.autoBuy = false;
  b.plan = {};
  assert.ok(G.masonSupply(s, b.id, 'goodstone', 10).ok);
  assert.equal(b.stock.goodstone, 10);
  run(s, 7);
  assert.equal(b.stock.goodstone - (b.lastReport.used.goodstone || 0) >= 10, true);
  assert.ok(G.masonSupply(s, b.id, 'goodstone', 0).ok);
  assert.equal(b.supply.goodstone, undefined);
});

test('yard layout: a stone stack next to a bench speeds it up, a frame next to it cuts cracks', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 98 });
  const b = mine(s);
  s.player.coin = 3000;
  const bench = b.pit.items.find((i) => i.type === 'bench');
  const w = b.crew[0];
  const work = G.mason.labor(b, w);
  const crack = G.mason.odds(b, 'block').crack;
  // Find spots touching the bench.
  const spot = (type) => {
    for (let y = 0; y < b.pit.h; y++) for (let x = 0; x < b.pit.w; x++) {
      if (!G.canPlaceItem(b.pit, type, x, y, 0)) continue;
      const touch = Math.abs(y - bench.y) <= 1 && x <= bench.x + 2 && x + G.INTERIOR_ITEMS[type].w >= bench.x;
      if (touch) return [x, y];
    }
    return null;
  };
  assert.ok(G.placeInteriorItem(s, b.id, 'stack', ...spot('stack')).ok);
  assert.ok(G.mason.yard(b)[0].stack);
  assert.ok(G.mason.labor(b, w) > work);
  assert.ok(G.placeInteriorItem(s, b.id, 'frame', ...spot('frame')).ok);
  assert.ok(G.mason.odds(b, 'block').crack < crack);
});

test('carved products need their station, come in grades, and use blocks of that grade', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 99 });
  const b = mine(s);
  s.player.coin = 3000;
  b.autoBuy = false;
  b.autoSell = false;
  assert.ok(G.GOODS.goodlintel && G.GOODS.finestatue && G.GOODS.hearth);
  assert.equal(G.GOODS.lintel.shopOnly, false);
  assert.equal(G.GOODS.goodlintel.shopOnly, true);
  b.plan = { hearth: 1 };
  b.stock = { block: 5 };
  G.endDay(s);
  assert.equal(b.stock.block, 5, 'no slab, no hearthstones');
  assert.match(b.lastReport.note, /dressing slab/);
  const free = (type) => { for (let y = 0; y < b.pit.h; y++) for (let x = 0; x < b.pit.w; x++) if (G.canPlaceItem(b.pit, type, x, y, 0)) return [x, y]; return null; };
  assert.ok(G.placeInteriorItem(s, b.id, 'slab', ...free('slab')).ok);
  b.plan = { hearth: 4 };
  const before = b.stock.block;
  G.endDay(s);
  assert.equal(b.stock.block, before - 2, 'one slab carves 2 a day');
  assert.ok((b.lastReport.made.hearth || 0) + (b.lastReport.cracked || 0) === 2);
});

test('commissions are offered, accepted, delivered from stock and paid', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 100 });
  const b = mine(s);
  b.autoSell = false;
  let tries = 0;
  while (!b.commissions.some((c) => c.status === 'offered') && tries++ < 200) G.endDay(s);
  const c = b.commissions.find((x) => x.status === 'offered');
  assert.ok(c, 'an offer came in');
  assert.ok(G.commissionAccept(s, b.id, c.id).ok);
  assert.equal(G.mason.reserve(b)[c.good], c.qty);
  b.stock[c.good] = c.qty;
  const coin = s.player.coin;
  const rep = s.player.reputation;
  G.endDay(s);
  assert.equal(c.status, 'done');
  assert.ok(s.player.coin > coin);
  assert.ok(s.player.reputation > rep);
  // A missed deadline fails.
  const d = { id: 999, client: 'X', note: 'y', good: 'grave', qty: 1, pay: 10, days: 1, status: 'active', offeredDay: s.day, due: s.day - 1 };
  b.commissions.push(d);
  b.stock.grave = 0;
  G.endDay(s);
  assert.equal(d.status, 'failed');
});

test('great works: announced, rank-gated delivery, stages finish, bonus and rank 5 credit', () => {
  const s = G.newGame({ trade: 'stoneworker', seed: 5 });
  const b = mine(s);
  s.day = G.greatWorks.data.firstDay;
  G.endDay(s);
  const st = G.greatWorks.stage(s);
  assert.ok(st, 'a work is announced');
  assert.equal(st.def.id, 'wall');
  b.stock.block = 50;
  assert.equal(G.greatWorkDeliver(s, b.id, 'block', 10).ok, false, 'rank 1 cannot deliver');
  b.rank = 4;
  const coin = s.player.coin;
  const r = G.greatWorkDeliver(s, b.id, 'block', 10);
  assert.ok(r.ok);
  assert.equal(b.stock.block, 40);
  assert.equal(s.player.coin, coin + G.greatWorks.pay('block', 10));
  // Fill every stage ourselves so the player has a big share.
  for (let i = 0; i < 3; i++) {
    const cur = G.greatWorks.stage(s);
    for (const [g, n] of Object.entries(cur.left)) { b.stock[g] = (b.stock[g] || 0) + n; if (n) assert.ok(G.greatWorkDeliver(s, b.id, g, n).ok); }
  }
  assert.equal(G.greatWorks.stage(s), null);
  assert.equal(s.greatWorks.done[0].id, 'wall');
  assert.ok(s.greatWorks.done[0].share > 90);
  assert.equal(b.greatWorks, 1);
  assert.ok(G.greatWorks.bonus(s, 'pop') > 0);
});

test('great works finish without the player through regional masons', () => {
  const s = G.newGame({ trade: 'miner', seed: 3 });
  run(s, G.greatWorks.data.firstDay + 260);
  assert.ok(s.greatWorks.done.length >= 1);
  assert.equal(s.greatWorks.done[0].share, 0);
});
