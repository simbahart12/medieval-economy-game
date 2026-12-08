// Interiors: a small grid per building with placed items.
import { INTERIOR_ITEMS, CONFIG, QUARRY } from './data.js';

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

export function appealBonus(biz) {
  return Math.min(interiorStats(biz).appeal, CONFIG.maxAppealBonus) / 100;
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

// Which grid an item goes in: a quarry pit or the building's floor.
export function gridFor(biz, type) {
  return INTERIOR_ITEMS[type] && INTERIOR_ITEMS[type].pit ? biz.pit : biz.interior;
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

// Starting furniture: enough stations for the starting crew, one storage item and a counter.
// A quarry's building gets no stations (its crew works in the pit) but a sign out front.
export function defaultInterior(trade, w, h, workers, nextId) {
  const interior = { w, h, items: [] };
  if (trade === 'miner') {
    for (const type of ['counter', 'chest', 'sign']) autoPlace(interior, type, nextId);
    return interior;
  }
  const add = (type) => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        for (const rot of [0, 1]) {
          if (canPlaceItem(interior, type, x, y, rot)) {
            interior.items.push({ id: nextId(), type, x, y, rot });
            return;
          }
        }
      }
    }
  };
  for (let i = 0; i < Math.ceil(workers / 2); i++) add('station');
  add(trade === 'builder' ? 'rack' : 'chest');
  add('counter');
  return interior;
}
