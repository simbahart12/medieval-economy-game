// Interiors: a small grid per building with placed items.
import { INTERIOR_ITEMS, CONFIG, QUARRY, LAYOUT } from './data.js';

export function itemSize(type, rot) {
  const d = INTERIOR_ITEMS[type];
  return rot % 2 ? [d.h, d.w] : [d.w, d.h];
}

export function interiorStats(biz) {
  const s = { slots: 0, storage: 0, appeal: 0 };
  if (!biz.interior) return s;
  for (const it of [...biz.interior.items, ...(biz.pit ? biz.pit.items : [])]) {
    const d = INTERIOR_ITEMS[it.type];
    s.slots += d.slots || 0;
    s.storage += d.storage || 0;
    s.appeal += d.appeal || 0;
  }
  return s;
}

// Market sale-price bonus from the shop's layout appeal (capped).
export function appealBonus(biz) {
  if (!biz.interior) return 0;
  return Math.min(shopLayout(biz.interior).appeal, CONFIG.maxAppealBonus) / 100;
}

// ---------- Shop layout ----------

// The door is in the far left wall (column x = 0, the street side). Shops have doorY; other grids have no door.
export function doorCell(grid) {
  if (grid.doorY == null) return null;
  return { x: 0, y: Math.min(grid.doorY, grid.h - 1) };
}

// The free cell along the left wall nearest the middle, for a new or converted shop.
export function pickDoorY(grid) {
  const mid = Math.floor(grid.h / 2);
  const order = [...Array(grid.h).keys()].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  return order.find((y) => !itemAt(grid, 0, y)) ?? mid;
}

export function itemCells(it) {
  const [w, h] = itemSize(it.type, it.rot);
  const out = [];
  for (let x = it.x; x < it.x + w; x++) for (let y = it.y; y < it.y + h; y++) out.push({ x, y });
  return out;
}

// Works out how good a shop's layout is. Returns:
//  appeal: total layout appeal; mult: customer multiplier from it;
//  items: { [id]: { value, why } } for every item; cells: 'walk' | 'blocked' per empty cell;
//  reachable empty share, counter found, door blocked.
export function shopLayout(grid) {
  const W = grid.w;
  const H = grid.h;
  const key = (x, y) => y * W + x;
  const door = doorCell(grid);
  const occupied = new Map();
  for (const it of grid.items) for (const c of itemCells(it)) occupied.set(key(c.x, c.y), it);
  // Walk in from the door over open floor.
  const reach = new Set();
  const doorBlocked = !door || occupied.has(key(door.x, door.y));
  if (!doorBlocked) {
    const q = [door];
    reach.add(key(door.x, door.y));
    while (q.length) {
      const { x, y } = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const k = key(nx, ny);
        if (reach.has(k) || occupied.has(k)) continue;
        reach.add(k);
        q.push({ x: nx, y: ny });
      }
    }
  }
  const touches = (it) => itemCells(it).some(({ x, y }) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => reach.has(key(x + dx, y + dy))));
  const items = {};
  const counters = grid.items.filter((it) => INTERIOR_ITEMS[it.type].appeal && it.type === 'counter' && touches(it));
  const dist = (a, b) => {
    let best = 99;
    for (const p of itemCells(a)) for (const q of itemCells(b)) best = Math.min(best, Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)));
    return best;
  };
  let appeal = 0;
  for (const it of grid.items) {
    const base = INTERIOR_ITEMS[it.type].appeal || 0;
    if (!base) continue;
    let value = base;
    let why = '';
    if (!touches(it)) { value = 0; why = 'customers cannot reach it'; }
    else if (it.type === 'sign') {
      const front = itemCells(it).some((c) => c.x === 0);
      if (LAYOUT.signFrontOnly && !front) { value = 0; why = 'signs only work along the door wall, by the street'; }
      else why = 'seen from the street';
    } else if (it.type === 'shelf' || it.type === 'plinth') {
      const near = counters.some((c) => dist(it, c) <= LAYOUT.nearCounter);
      value = Math.round(base * (near ? LAYOUT.nearCounterMult : LAYOUT.shelfAlone));
      why = near ? 'next to a counter: sells well' : 'too far from a counter';
    } else if (it.type === 'counter') why = 'customers pay here';
    items[it.id] = { value, why };
    appeal += value;
  }
  const empty = W * H - occupied.size;
  const free = reach.size / (W * H);
  const crowd = Math.min(1, free / LAYOUT.freeTarget);
  appeal = Math.round(appeal * crowd);
  const bonus = LAYOUT.maxCustomerBonus * (appeal / (appeal + LAYOUT.half));
  let mult = (1 + bonus) * crowd;
  if (!counters.length) mult *= LAYOUT.noCounterMult;
  if (doorBlocked) mult = 0;
  const cells = {};
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!occupied.has(key(x, y))) cells[key(x, y)] = reach.has(key(x, y)) ? 'walk' : 'blocked';
  }
  return { appeal, mult, items, cells, key, free, crowd, counter: counters.length > 0, doorBlocked, empty };
}

export function itemAt(interior, x, y) {
  for (const it of interior.items) {
    const [w, h] = itemSize(it.type, it.rot);
    if (x >= it.x && x < it.x + w && y >= it.y && y < it.y + h) return it;
  }
  return null;
}

export function canPlaceItem(interior, type, x, y, rot, ignoreId = null) {
  const [w, h] = itemSize(type, rot);
  if (x < 0 || y < 0 || x + w > interior.w || y + h > interior.h) return false;
  const door = doorCell(interior);
  if (door && door.x >= x && door.x < x + w && door.y >= y && door.y < y + h) return false;
  for (let i = x; i < x + w; i++) {
    for (let j = y; j < y + h; j++) {
      const hit = itemAt(interior, i, j);
      if (hit && hit.id !== ignoreId) return false;
    }
  }
  return true;
}

// Winches in a quarry pit: each speeds up hauling and digging.
export function winchCount(biz) {
  if (!biz.pit) return 0;
  return Math.min(QUARRY.maxWinches, biz.pit.items.filter((i) => i.type === 'winch').length);
}

export function pitCount(biz, type, max) {
  if (!biz.pit) return 0;
  return Math.min(max, biz.pit.items.filter((i) => i.type === type).length);
}

export function pitSlots(pit) {
  return Math.floor((pit.w * pit.h) / QUARRY.pitTilesPerMiner);
}

// Which grid an item goes in: the work area (a quarry pit or a mason's yard) or the building's floor.
export function gridFor(biz, type) {
  const d = INTERIOR_ITEMS[type];
  if (!d) return biz.interior;
  if (d.pit) return biz.quarry ? biz.pit : null;
  if (d.yard) return biz.quarry ? null : biz.pit || null;
  return biz.interior;
}

// A new mason's yard: banker benches for the crew.
export function defaultYard(w, h, workers, nextId) {
  const yard = { w, h, items: [] };
  for (let i = 0; i < Math.max(1, Math.ceil(workers / 2)); i++) autoPlace(yard, 'bench', nextId);
  return yard;
}

// Find a placed item in either grid.
export function findItem(biz, itemId) {
  for (const grid of [biz.interior, biz.pit]) {
    const it = grid && grid.items.find((i) => i.id === itemId);
    if (it) return { grid, item: it };
  }
  return null;
}

export function autoPlace(grid, type, nextId) {
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      for (const rot of [0, 1]) {
        if (canPlaceItem(grid, type, x, y, rot)) {
          const it = { id: nextId(), type, x, y, rot };
          grid.items.push(it);
          return it;
        }
      }
    }
  }
  return null;
}

// A new quarry pit: one winch in the corner.
export function defaultPit(w, h, nextId) {
  const pit = { w, h, items: [] };
  autoPlace(pit, 'winch', nextId);
  return pit;
}

// Put an item at a chosen spot if it fits, else wherever it fits first.
function placeAt(grid, type, x, y, rot, nextId) {
  if (canPlaceItem(grid, type, x, y, rot)) {
    const it = { id: nextId(), type, x, y, rot };
    grid.items.push(it);
    return it;
  }
  return autoPlace(grid, type, nextId);
}

// Starting furniture: enough stations for the starting crew and a storage item at the back,
// a counter near the door and a sign on the door wall, with the door left clear.
// A quarry's building gets no stations (its crew works in the pit).
export function defaultInterior(trade, w, h, workers, nextId) {
  const interior = { w, h, items: [], doorY: Math.floor(h / 2) };
  if (trade !== 'miner' && trade !== 'stoneworker') for (let i = 0; i < Math.ceil(workers / 2); i++) autoPlace(interior, 'station', nextId);
  placeAt(interior, trade === 'builder' ? 'rack' : 'chest', w - 1, 0, 0, nextId);
  placeAt(interior, 'counter', 1, h - 1, 0, nextId);
  placeAt(interior, 'sign', 0, 0, 0, nextId);
  return interior;
}
