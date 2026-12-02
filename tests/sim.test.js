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
  const s = G.newGame({ trade: 'miner', seed: 1 });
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

function findSpot(b, type) {
  for (let y = 0; y < b.interior.h; y++) for (let x = 0; x < b.interior.w; x++) for (const rot of [0, 1]) {
    if (G.canPlaceItem(b.interior, type, x, y, rot)) return { x, y, rot };
  }
  throw new Error('no room');
}
