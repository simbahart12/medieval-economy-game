// Building art shared by the town map and the interior screen: furniture,
// the open quarry pit, and the "cutaway" look buildings get when you zoom in.
// Placeholder pixel art made of boxes and lines. Reads state only.
import { itemSize } from '../sim/interior.js';
import { toScreen, footprint, drawFootprint, drawBox, drawRoof, shade, drawFlag, hash } from './iso.js';

export const ITEM_STYLE = {
  station: { color: '#8a5a2b', h: 7 },
  chest: { color: '#9b6a35', h: 6 },
  rack: { color: '#6e4a2a', h: 15 },
  shelf: { color: '#a8743d', h: 13 },
  counter: { color: '#b89366', h: 7 },
  sign: { color: '#c9a227', h: 12 },
  // Home furniture (decoration only, not part of the game rules).
  bed: { color: '#a33b3b', h: 5 },
  table: { color: '#8a5a2b', h: 6 },
  hearth: { color: '#7d7a75', h: 12 },
  stool: { color: '#9b6a35', h: 4 },
  // Quarry pit upgrades.
  sorter: { color: '#8a6a45', h: 6 },
  shed: { color: '#6e5a44', h: 12 },
  pump: { color: '#5d6d7e', h: 10 },
  // Mason's yard.
  bench: { color: '#9a958c', h: 8 },
  sawpit: { color: '#5e4630', h: 3 },
  frame: { color: '#7a5230', h: 16 },
  stack: { color: '#b3ada1', h: 9 },
  trestle: { color: '#7a5230', h: 7 },
  slab: { color: '#a9a397', h: 5 },
  letterbench: { color: '#8a6a45', h: 8 },
  millframe: { color: '#6e4a2a', h: 6 },
  lathe: { color: '#5e4630', h: 10 },
  stand: { color: '#8a5a2b', h: 12 },
  plinth: { color: '#c9c4b8', h: 10 },
};

// Small details on top of a piece of furniture.
export function decorate(ctx, type, top) {
  const cx = Math.round((top.t.x + top.b.x) / 2);
  const cy = Math.round((top.t.y + top.b.y) / 2);
  ctx.fillStyle = '#d0d4d9';
  if (type === 'station') ctx.fillRect(cx - 3, cy - 2, 6, 2);
  if (type === 'shelf') { ctx.fillStyle = '#d4ac0d'; ctx.fillRect(cx - 2, cy - 2, 2, 2); ctx.fillStyle = '#2e86c1'; ctx.fillRect(cx + 1, cy - 2, 2, 2); }
  if (type === 'sign') { ctx.fillStyle = '#7a1f1f'; ctx.fillRect(cx - 3, cy - 4, 6, 3); }
  if (type === 'chest') { ctx.fillStyle = '#e0c060'; ctx.fillRect(cx - 1, cy - 1, 2, 2); }
  if (type === 'bed') { ctx.fillStyle = '#efe6d6'; ctx.fillRect(cx - 4, cy - 1, 3, 2); }
  if (type === 'hearth') { ctx.fillStyle = '#e8692c'; ctx.fillRect(cx - 1, cy - 1, 3, 2); }
  if (type === 'sorter') { ctx.fillStyle = '#b9b3a6'; ctx.fillRect(cx - 4, cy - 1, 3, 2); ctx.fillStyle = '#e8e2d2'; ctx.fillRect(cx + 1, cy - 1, 3, 2); }
  if (type === 'shed') { ctx.fillStyle = '#4d4f57'; ctx.fillRect(cx - 5, cy - 2, 10, 3); }
  if (type === 'bench') { ctx.fillStyle = '#d8d2c4'; ctx.fillRect(cx - 3, cy - 2, 5, 3); }
  if (type === 'sawpit') { ctx.fillStyle = '#c9b48a'; ctx.fillRect(cx - 5, cy - 1, 10, 1); }
  if (type === 'frame') { ctx.fillStyle = '#3b2a1a'; ctx.fillRect(cx, cy - 1, 1, 6); ctx.fillStyle = '#c9c4b8'; ctx.fillRect(cx - 1, cy + 5, 3, 2); }
  if (type === 'stack') { ctx.fillStyle = '#d6d0c4'; ctx.fillRect(cx - 4, cy - 2, 3, 2); ctx.fillRect(cx + 1, cy - 2, 3, 2); ctx.fillRect(cx - 2, cy - 4, 4, 2); }
  if (type === 'pump') { ctx.fillStyle = '#2b2f36'; ctx.fillRect(cx - 1, cy - 6, 2, 6); ctx.fillStyle = '#4a90c8'; ctx.fillRect(cx + 1, cy - 1, 3, 2); }
}

// Furniture for homes, which have no business layout of their own.
const HOME_DECOR = {
  cottage: [
    { type: 'bed', x: 0, y: 0, w: 2, h: 1 }, { type: 'hearth', x: 3, y: 0, w: 1, h: 1 },
    { type: 'table', x: 1, y: 2, w: 1, h: 1 }, { type: 'stool', x: 2, y: 2, w: 1, h: 1 }, { type: 'chest', x: 0, y: 3, w: 1, h: 1 },
  ],
  townhouse: [
    { type: 'bed', x: 0, y: 0, w: 2, h: 1 }, { type: 'bed', x: 3, y: 0, w: 2, h: 1 }, { type: 'hearth', x: 5, y: 2, w: 1, h: 1 },
    { type: 'table', x: 1, y: 3, w: 2, h: 1 }, { type: 'stool', x: 1, y: 4, w: 1, h: 1 }, { type: 'stool', x: 2, y: 4, w: 1, h: 1 },
    { type: 'shelf', x: 0, y: 6, w: 1, h: 1 }, { type: 'chest', x: 4, y: 6, w: 1, h: 1 },
  ],
};

// Map a spot in a room (cells) onto a building's footprint on the town map (tiles).
function roomToTile(b, room, inset) {
  const fx = (b.w - 2 * inset) / room.w;
  const fy = (b.h - 2 * inset) / room.h;
  return { fx, fy, at: (x, y) => ({ x: b.x + inset + x * fx, y: b.y + inset + y * fy }) };
}

function placedItems(room) {
  return room.items.map((it) => {
    const [w, h] = it.w ? [it.w, it.h] : itemSize(it.type, it.rot);
    return { ...it, w, h };
  }).sort((a, c) => a.x + a.w + a.y + a.h - (c.x + c.w + c.y + c.h));
}

// A roofed building seen with its roof and front walls lifted off.
export function drawCutaway(ctx, b, { room, wall, wallH, owned, selected }) {
  const inset = 0.12;
  const [t, r, bt, l] = footprint(b.x, b.y, b.w, b.h, inset);
  const up = (p) => ({ x: p.x, y: p.y - wallH });
  const quad = (pts, fill) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  // Back walls, then the floor.
  quad([l, t, up(t), up(l)], shade(wall, 0.92));
  quad([t, r, up(r), up(t)], shade(wall, 0.76));
  drawFootprint(ctx, b.x, b.y, b.w, b.h, '#a87d4f', 'rgba(0,0,0,0.35)', inset);
  // Furniture, scaled down to fit the footprint.
  const map = roomToTile(b, room, inset);
  for (const it of placedItems(room)) {
    const st = ITEM_STYLE[it.type] || ITEM_STYLE.chest;
    const p = map.at(it.x, it.y);
    const height = Math.max(2, Math.round(st.h * map.fx * 1.6));
    const top = drawBox(ctx, p.x, p.y, it.w * map.fx, it.h * map.fy, height, st.color, { inset: 0.02 });
    decorate(ctx, it.type, top);
  }
  // Stubs of the front walls, so the room still reads as a building.
  ctx.strokeStyle = shade(wall, 0.6);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(l.x, l.y - 1); ctx.lineTo(bt.x, bt.y - 1); ctx.lineTo(r.x, r.y - 1);
  ctx.stroke();
  ctx.lineWidth = 1;
  if (owned) drawFlag(ctx, up(t));
  if (selected) drawFootprint(ctx, b.x, b.y, b.w, b.h, null, '#fff');
}

export function homeRoom(type, interior) {
  return { w: interior[0], h: interior[1], items: HOME_DECOR[type] || [] };
}

// ---------- The quarry: a small stone building beside an open, stepped pit ----------

const ROCK = '#8c8577';
const QUARRY_WALL = '#8f8a82';
const QUARRY_ROOF = '#4d4f57';

// Where the pit and the building sit inside the quarry's 2x2 plot. The pit's
// patch of ground grows a little as the pit is extended; the plot itself does not.
export function quarryRects(b, biz) {
  const pit = biz.pit || { w: 4, h: 3 };
  const pw = Math.min(b.w, 1.35 + (pit.w - 4) * 0.16);
  const ph = Math.min(b.h * 0.62, 0.95 + (pit.h - 3) * 0.07);
  return {
    pit: { x: b.x + b.w - pw, y: b.y, w: pw, h: ph },
    house: { x: b.x + 0.12, y: b.y + b.h - 0.82, w: 0.8, h: 0.7 },
  };
}

// The stepped hole: one terrace per layer reached, clipped to its mouth.
export function drawPitHole(ctx, r, q, workers, close, salt = 0) {
  const levels = Math.min(4, 1 + (q ? q.layer : 1));
  const k = Math.min(r.w, r.h);
  const step = k > 0.9 ? 5 : 3;
  const mouthIns = 0.08 * k;
  const mouth = footprint(r.x, r.y, r.w, r.h, mouthIns);
  ctx.save();
  ctx.beginPath();
  mouth.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = shade(ROCK, 0.35);
  ctx.fill();
  const insStep = 0.07 * k;
  for (let i = 0; i < levels; i++) {
    const ins = mouthIns + i * insStep;
    const d = i * step;
    drawFootprint(ctx, r.x, r.y, r.w, r.h, shade(ROCK, 1.08 - i * 0.1), 'rgba(0,0,0,0.3)', ins, -d);
    const [t, rr, , l] = footprint(r.x, r.y, r.w, r.h, i === levels - 1 ? ins : ins + insStep, -d);
    const dn = (p) => ({ x: p.x, y: p.y + step });
    for (const [pts, f] of [[[l, t, dn(t), dn(l)], 0.55], [[t, rr, dn(rr), dn(t)], 0.42]]) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.closePath();
      ctx.fillStyle = shade(ROCK, f - i * 0.08);
      ctx.fill();
    }
    if (i === levels - 1) drawFootprint(ctx, r.x, r.y, r.w, r.h, shade(ROCK, 0.62), null, ins, -(d + step));
  }
  if (q && q.dig) {
    const c = toScreen(r.x + r.w / 2, r.y + r.h / 2);
    ctx.fillStyle = '#1e1c19';
    ctx.fillRect(Math.round(c.x - 3), Math.round(c.y + levels * step - 1), 6, 3);
  }
  // Floodwater pooled on the pit floor.
  if (q && q.layer > 0 && q.water > 5) {
    ctx.globalAlpha = Math.min(0.75, 0.2 + q.water / 150);
    drawFootprint(ctx, r.x, r.y, r.w, r.h, '#3f7fb5', null, mouthIns + (levels - 1) * insStep, -(levels * step - 1));
    ctx.globalAlpha = 1;
  }
  const floorIns = mouthIns + levels * insStep;
  for (let i = 0; i < workers.length; i++) {
    if (workers[i]) continue; // hurt: off work
    const fx = r.x + floorIns + (0.15 + 0.7 * hash(i, salt, 3)) * (r.w - 2 * floorIns);
    const fy = r.y + floorIns + (0.15 + 0.7 * hash(salt, i, 5)) * (r.h - 2 * floorIns);
    const p = toScreen(fx, fy);
    drawMiner(ctx, Math.round(p.x), Math.round(p.y + levels * step), close);
  }
  ctx.restore();
  drawFootprint(ctx, r.x, r.y, r.w, r.h, null, 'rgba(40,36,30,0.6)', mouthIns);
}

export function drawQuarry(ctx, b, biz, { selected, close }) {
  const { pit, house } = quarryRects(b, biz);
  // Gravel yard over the whole plot.
  drawFootprint(ctx, b.x, b.y, b.w, b.h, '#a39b8b', '#6f685c', 0.03);
  drawPitHole(ctx, pit, biz.quarry, (biz.crew || []).map((w) => !!w.hurt), close, b.id);
  // Winches stand on the rim, placed where they are in the pit's own layout.
  if (biz.pit) {
    for (const it of biz.pit.items) {
      if (it.type !== 'winch') continue;
      const fx = (it.x + 0.5) / biz.pit.w;
      const fy = (it.y + 0.5) / biz.pit.h;
      // Push each winch out to the nearest rim so it overlooks the hole.
      const edge = Math.min(fx, fy) === fx ? { x: 0.06, y: fy } : { x: fx, y: 0.06 };
      const p = toScreen(pit.x + edge.x * pit.w, pit.y + edge.y * pit.h);
      drawWinch(ctx, Math.round(p.x), Math.round(p.y));
    }
  }
  // Stock waiting to be sold: a pile that grows with what is in storage.
  const stock = Object.values(biz.stock).reduce((a, n) => a + n, 0);
  if (stock > 0) {
    const p = toScreen(b.x + b.w - 0.3, b.y + b.h - 0.3);
    drawStonePile(ctx, Math.round(p.x), Math.round(p.y), Math.min(4, 1 + Math.floor(stock / 25)));
  }
  const cart = toScreen(b.x + 1.25, b.y + b.h - 0.75);
  drawCart(ctx, Math.round(cart.x), Math.round(cart.y));
  // The building: the shop where customers buy the better stone.
  const owned = biz.owner === 'player';
  if (close) {
    drawCutaway(ctx, house, { room: biz.interior, wall: QUARRY_WALL, wallH: 8, owned, selected: false });
  } else {
    const top = drawBox(ctx, house.x, house.y, house.w, house.h, 8, QUARRY_WALL, { inset: 0.05 });
    const d = toScreen(house.x + 0.05, house.y + house.h * 0.6);
    ctx.fillStyle = '#4a3220';
    ctx.fillRect(Math.round(d.x - 3), Math.round(d.y - 6), 3, 5);
    const apex = drawRoof(ctx, top, 6, QUARRY_ROOF);
    if (owned) drawFlag(ctx, apex);
    const sp = toScreen(house.x + house.w + 0.05, house.y + house.h);
    drawSignPost(ctx, Math.round(sp.x), Math.round(sp.y));
  }
  if (selected) drawFootprint(ctx, b.x, b.y, b.w, b.h, null, '#fff');
}

export function drawMiner(ctx, x, y, close) {
  ctx.fillStyle = '#5b3b22';
  ctx.fillRect(x - 1, y - 4, 2, 3);
  ctx.fillStyle = '#e2b48a';
  ctx.fillRect(x - 1, y - 6, 2, 2);
  if (close) {
    // A pick over the shoulder.
    ctx.fillStyle = '#6b4a2a';
    ctx.fillRect(x + 1, y - 7, 1, 4);
    ctx.fillStyle = '#c9ccd1';
    ctx.fillRect(x, y - 8, 3, 1);
  }
}

export function drawWinch(ctx, x, y) {
  // An A-frame with a rope and bucket hanging toward the pit.
  ctx.strokeStyle = '#6b4a2a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 4, y); ctx.lineTo(x, y - 11); ctx.lineTo(x + 4, y);
  ctx.moveTo(x - 2, y - 5); ctx.lineTo(x + 2, y - 5);
  ctx.stroke();
  ctx.strokeStyle = '#d8c9a3';
  ctx.beginPath();
  ctx.moveTo(x + 0.5, y - 11); ctx.lineTo(x + 3.5, y + 4);
  ctx.stroke();
  ctx.fillStyle = '#4a3220';
  ctx.fillRect(x + 2, y + 4, 3, 2);
  ctx.fillStyle = '#3b2a1a';
  ctx.fillRect(x - 1, y - 12, 3, 2);
}

export function drawStonePile(ctx, x, y, size) {
  const blocks = [[0, 0], [-3, 1], [3, 1], [-1, -2], [2, -2], [0, -4], [-3, -2], [3, -3]];
  for (let i = 0; i < Math.min(blocks.length, size * 2 + 1); i++) {
    const [dx, dy] = blocks[i];
    ctx.fillStyle = i % 2 ? '#b9b3a6' : '#a29c90';
    ctx.fillRect(x + dx - 2, y + dy - 2, 4, 3);
    ctx.fillStyle = '#d6d1c6';
    ctx.fillRect(x + dx - 2, y + dy - 2, 4, 1);
  }
}

function drawCart(ctx, x, y) {
  ctx.fillStyle = '#7a5230';
  ctx.fillRect(x - 4, y - 5, 8, 3);
  ctx.fillStyle = '#b9b3a6';
  ctx.fillRect(x - 3, y - 7, 6, 2);
  ctx.fillStyle = '#2e241a';
  ctx.fillRect(x - 3, y - 2, 2, 2);
  ctx.fillRect(x + 1, y - 2, 2, 2);
  ctx.fillStyle = '#6b4a2a';
  ctx.fillRect(x + 4, y - 4, 3, 1);
}

function drawSignPost(ctx, x, y) {
  ctx.fillStyle = '#4a3220';
  ctx.fillRect(x, y - 8, 1, 8);
  ctx.fillStyle = '#c9a227';
  ctx.fillRect(x - 3, y - 9, 7, 3);
}
