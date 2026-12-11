// Draws a building interior on its own screen. Reads state only.
// A quarry shows two grids side by side: its building (the shop floor) and its pit.
import { itemSize, canPlaceItem, gridFor, itemAt, shopLayout, doorCell } from '../sim/interior.js';
import { INTERIOR_ITEMS } from '../sim/data.js';
import { TH, toScreen, toTile, drawTile, drawBox, drawFootprint, shade, hash } from './iso.js';
import { ITEM_STYLE, decorate, drawWinch, drawMiner } from './buildingArt.js';

const PIT_DROP = 12; // the pit floor is drawn this many pixels below ground

// The grids on screen, in shared tile coordinates. The pit sits one tile past the building.
export function interiorParts(biz) {
  const parts = [{ key: 'floor', grid: biz.interior, ox: 0, oy: 0, drop: 0 }];
  // A quarry's pit is dug below ground; a mason's yard is open ground beside the shop.
  if (biz.pit) parts.push({ key: 'pit', grid: biz.pit, ox: biz.interior.w + 2, oy: 0, drop: biz.quarry ? PIT_DROP : 0 });
  return parts;
}

// Extension strips you can order: a column past the right edge, a row past the bottom edge.
function strips(part) {
  const g = part.grid;
  return [
    { part: part.key, side: 'x', x: part.ox + g.w, y: part.oy, w: 1, h: g.h },
    { part: part.key, side: 'y', x: part.ox, y: part.oy + g.h, w: g.w, h: 1 },
  ];
}

function inRect(t, r) {
  return t.x >= r.x && t.x < r.x + r.w && t.y >= r.y && t.y < r.y + r.h;
}

// What is under a point on screen: a cell of one of the grids (and any item there), or an extension strip.
export function interiorHit(biz, w, { strips: withStrips = false } = {}) {
  for (const part of [...interiorParts(biz)].reverse()) {
    const t = toTile(w.x, w.y + TH / 2 - part.drop);
    const lx = t.x - part.ox;
    const ly = t.y - part.oy;
    if (lx >= 0 && ly >= 0 && lx < part.grid.w && ly < part.grid.h) {
      return { part: part.key, grid: part.grid, x: lx, y: ly, item: itemAt(part.grid, lx, ly), tile: t };
    }
    if (withStrips) {
      for (const s of strips(part)) if (inRect(t, s)) return { strip: s, tile: t };
    }
  }
  return null;
}

// Where the hovered tile sits inside the grid a tool's item would go in.
export function cellFor(biz, w, type) {
  const grid = gridFor(biz, type);
  const part = interiorParts(biz).find((p) => p.grid === grid);
  if (!part || !w) return null;
  const t = toTile(w.x, w.y + TH / 2 - part.drop);
  return { part, x: t.x - part.ox, y: t.y - part.oy };
}

export function interiorBounds(biz) {
  const parts = interiorParts(biz);
  const w = Math.max(...parts.map((p) => p.ox + p.grid.w)) + 1;
  const h = Math.max(...parts.map((p) => p.oy + p.grid.h)) + 1;
  return { w, h };
}

export function interiorCenterWorld(biz) {
  const b = interiorBounds(biz);
  return toScreen(b.w / 2, b.h / 2);
}

function quad(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.stroke();
}

// The shop door: a dark threshold by the left wall with an arrow pointing in.
function drawDoor(ctx, part) {
  const d = doorCell(part.grid);
  if (!d) return;
  drawTile(ctx, part.ox + d.x, part.oy + d.y, '#5b3b22', '#f2c230');
  const c = toScreen(part.ox + d.x + 0.5, part.oy + d.y + 0.5);
  ctx.fillStyle = '#f2c230';
  const x = Math.round(c.x);
  const y = Math.round(c.y);
  ctx.fillRect(x - 1, y - 3, 2, 5);
  ctx.fillRect(x - 3, y - 3, 6, 1);
  ctx.fillRect(x - 2, y - 4, 4, 1);
}

// Layout view: open floor customers can walk on (green) or cannot reach (red).
function drawLayoutCells(ctx, part, L) {
  const g = part.grid;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const c = L.cells[L.key(x, y)];
    if (!c) continue;
    drawTile(ctx, part.ox + x, part.oy + y, c === 'walk' ? 'rgba(125,255,125,0.18)' : 'rgba(255,90,90,0.32)', null);
  }
}

function drawRoomShell(ctx, part) {
  const it = part.grid;
  const wallH = 28;
  const o = toScreen(part.ox, part.oy);
  const ex = toScreen(part.ox + it.w, part.oy);
  const ey = toScreen(part.ox, part.oy + it.h);
  const up = (p) => ({ x: p.x, y: p.y - wallH });
  quad(ctx, [o, ex, up(ex), up(o)], '#8c7b68');
  quad(ctx, [o, ey, up(ey), up(o)], '#a3917c');
  // The doorway in the left wall, if this room has one.
  const d = doorCell(it);
  if (d) {
    const a = toScreen(part.ox, part.oy + d.y + 0.15);
    const b = toScreen(part.ox, part.oy + d.y + 0.85);
    const lift = (p, h) => ({ x: p.x, y: p.y - h });
    quad(ctx, [a, b, lift(b, 20), lift(a, 20)], '#3a2616');
    quad(ctx, [lift(a, 20), lift(b, 20), lift(b, 22), lift(a, 22)], '#6b4a2c');
  }
  for (let y = 0; y < it.h; y++) {
    for (let x = 0; x < it.w; x++) {
      drawTile(ctx, part.ox + x, part.oy + y, (x + y) % 2 ? '#b08455' : '#a87d4f', 'rgba(0,0,0,0.12)');
    }
  }
}

// A mason's yard: packed earth and stone chips inside a low fence.
function drawYardShell(ctx, part) {
  const g = part.grid;
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const n = hash(x, y, 5);
      drawTile(ctx, part.ox + x, part.oy + y, shade('#a8987a', 0.9 + n * 0.1), 'rgba(0,0,0,0.12)');
      if (n > 0.7) {
        const c = toScreen(part.ox + x + 0.3 + n * 0.4, part.oy + y + 0.5);
        ctx.fillStyle = '#d6d0c4';
        ctx.fillRect(Math.round(c.x), Math.round(c.y), 2, 1);
      }
    }
  }
  // Fence posts along the back edges.
  ctx.fillStyle = '#6e4a2a';
  for (let x = 0; x <= g.w; x++) { const p = toScreen(part.ox + x, part.oy); ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 8, 2, 8); }
  for (let y = 1; y <= g.h; y++) { const p = toScreen(part.ox, part.oy + y); ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 8, 2, 8); }
  ctx.strokeStyle = '#8a5a2b';
  ctx.lineWidth = 1;
  const a = toScreen(part.ox, part.oy + g.h);
  const o = toScreen(part.ox, part.oy);
  const e = toScreen(part.ox + g.w, part.oy);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y - 6); ctx.lineTo(o.x, o.y - 6); ctx.lineTo(e.x, e.y - 6);
  ctx.stroke();
}

function drawPitShell(ctx, part, biz) {
  const g = part.grid;
  const d = part.drop;
  const ROCK = '#8c8577';
  // The gravel rim along the back edges, at ground level.
  drawFootprint(ctx, part.ox - 0.3, part.oy - 0.3, g.w + 0.3, 0.3, '#a39b8b', '#6f685c');
  drawFootprint(ctx, part.ox - 0.3, part.oy, 0.3, g.h, '#a39b8b', '#6f685c');
  // The far rock faces dropping to the pit floor.
  const o = toScreen(part.ox, part.oy);
  const ex = toScreen(part.ox + g.w, part.oy);
  const ey = toScreen(part.ox, part.oy + g.h);
  const dn = (p) => ({ x: p.x, y: p.y + d });
  quad(ctx, [o, ex, dn(ex), dn(o)], shade(ROCK, 0.45));
  quad(ctx, [o, ey, dn(ey), dn(o)], shade(ROCK, 0.6));
  ctx.save();
  ctx.translate(0, d);
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const n = hash(x, y, 7);
      drawTile(ctx, part.ox + x, part.oy + y, shade(ROCK, 0.88 + n * 0.12), 'rgba(0,0,0,0.15)');
    }
  }
  const q = biz.quarry;
  if (q && q.layer > 0 && q.water > 5) {
    ctx.globalAlpha = Math.min(0.7, 0.15 + q.water / 150);
    drawFootprint(ctx, part.ox, part.oy, g.w, g.h, '#3f7fb5', null);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawItems(ctx, app, part, L = null) {
  const tool = app.tool || {};
  const items = [...part.grid.items].sort((a, b) => {
    const [aw, ah] = itemSize(a.type, a.rot);
    const [bw, bh] = itemSize(b.type, b.rot);
    return a.x + aw + a.y + ah - (b.x + bw + b.y + bh);
  });
  ctx.save();
  ctx.translate(0, part.drop);
  for (const item of items) {
    if (tool.moveId === item.id) continue;
    const [w, h] = itemSize(item.type, item.rot);
    const x = part.ox + item.x;
    const y = part.oy + item.y;
    const sel = app.selectedItemId === item.id;
    if (item.type === 'winch') {
      const c = toScreen(x + 0.5, y + 0.5);
      if (sel) drawTile(ctx, x, y, null, '#fff');
      drawWinch(ctx, Math.round(c.x), Math.round(c.y) + 2);
      continue;
    }
    const st = ITEM_STYLE[item.type] || ITEM_STYLE.chest;
    // In layout view, outline what helps (gold), what does nothing (red).
    let outline = sel ? '#fff' : 'rgba(0,0,0,0.4)';
    const info = L && L.items[item.id];
    if (info && !sel) outline = info.value === 0 ? '#ff6b6b' : info.value > (INTERIOR_ITEMS[item.type].appeal || 0) ? '#f2c230' : outline;
    const top = drawBox(ctx, x, y, w, h, st.h, st.color, { inset: 0.12, outline });
    decorate(ctx, item.type, top);
  }
  ctx.restore();
}

function drawCrew(ctx, biz, part) {
  const g = part.grid;
  ctx.save();
  ctx.translate(0, part.drop);
  for (let i = 0; i < biz.workers; i++) {
    if (biz.crew && biz.crew[i] && biz.crew[i].hurt) continue; // off work
    // Spread the miners over cells that have no winch.
    for (let k = 0; k < 12; k++) {
      const x = Math.floor(hash(i, k, 11) * g.w);
      const y = Math.floor(hash(k, i, 13) * g.h);
      if (itemAt(g, x, y)) continue;
      const p = toScreen(part.ox + x + 0.5, part.oy + y + 0.5);
      drawMiner(ctx, Math.round(p.x), Math.round(p.y) + 2, true);
      break;
    }
  }
  ctx.restore();
}

export function drawInterior(ctx, app) {
  const biz = app.state.businesses.find((b) => b.id === app.interiorBizId);
  if (!biz) return;
  const parts = interiorParts(biz);
  const tool = app.tool || {};
  ctx.save();
  ctx.translate(0, -TH / 2);

  const showLayout = !!(app.layoutView || tool.type || tool.move || tool.door) && biz.interior.doorY != null;
  const L = biz.interior.doorY != null ? shopLayout(biz.interior) : null;
  for (const part of parts) {
    if (part.key === 'pit') { if (biz.quarry) drawPitShell(ctx, part, biz); else drawYardShell(ctx, part); } else {
      drawRoomShell(ctx, part);
      if (showLayout) drawLayoutCells(ctx, part, L);
      drawDoor(ctx, part);
      if (tool.door) for (let y = 0; y < part.grid.h; y++) drawTile(ctx, part.ox, part.oy + y, null, '#f2c230');
    }
  }

  // Edit mode: the strips you can add, and any already on order.
  if (tool.expand) {
    for (const part of parts) {
      const pending = app.pendingStrips && app.pendingStrips[part.key];
      ctx.save();
      ctx.translate(0, part.drop);
      for (const s of strips(part)) {
        const on = app.expandPick && app.expandPick.part === s.part && app.expandPick.side === s.side;
        const busy = pending && pending.side === s.side;
        const fill = busy ? 'rgba(242,194,48,0.45)' : on ? 'rgba(125,255,125,0.45)' : 'rgba(125,200,255,0.22)';
        const line = busy ? '#f2c230' : on ? '#7dff7d' : '#7dc8ff';
        drawFootprint(ctx, s.x, s.y, s.w, s.h, fill, line);
        const c = toScreen(s.x + s.w / 2, s.y + s.h / 2);
        ctx.fillStyle = line;
        if (busy) ctx.fillRect(Math.round(c.x - 3), Math.round(c.y - 1), 6, 2);
        else {
          ctx.fillRect(Math.round(c.x - 3), Math.round(c.y), 7, 1);
          ctx.fillRect(Math.round(c.x), Math.round(c.y - 3), 1, 7);
        }
      }
      ctx.restore();
    }
  }

  // Ghost of the item being placed, in the grid it belongs to.
  if (tool.type && app.hoverWorld) {
    const cell = cellFor(biz, app.hoverWorld, tool.type);
    if (cell) {
      const [w, h] = itemSize(tool.type, tool.rot);
      const ok = canPlaceItem(cell.part.grid, tool.type, cell.x, cell.y, tool.rot, tool.moveId || null);
      ctx.save();
      ctx.translate(0, cell.part.drop);
      drawFootprint(ctx, cell.part.ox + cell.x, cell.part.oy + cell.y, w, h, ok ? 'rgba(125,255,125,0.35)' : 'rgba(255,90,90,0.35)', ok ? '#7dff7d' : '#ff6b6b');
      ctx.restore();
    }
  }

  for (const part of parts) {
    drawItems(ctx, app, part, part.key === 'floor' && showLayout ? L : null);
    if (part.key === 'pit') drawCrew(ctx, biz, part);
  }

  // Hover outline.
  const hit = app.hoverWorld && !tool.type ? interiorHit(biz, app.hoverWorld) : null;
  if (hit) {
    const part = parts.find((p) => p.key === hit.part);
    ctx.save();
    ctx.translate(0, part.drop);
    drawTile(ctx, part.ox + hit.x, part.oy + hit.y, null, tool.remove ? '#ff6b6b' : 'rgba(255,255,255,0.8)');
    ctx.restore();
  }
  ctx.restore();
}
