// Draws a building interior on its own screen. Reads state only.
import { itemSize, canPlaceItem } from '../sim/interior.js';
import { TH, toScreen, toTile, drawTile, drawBox, drawFootprint } from './iso.js';
import { ITEM_STYLE, decorate } from './buildingArt.js';

export function interiorTileAtWorld(p) {
  return toTile(p.x, p.y + TH / 2);
}

export function interiorCenterWorld(interior) {
  return toScreen(interior.w / 2, interior.h / 2);
}

export function drawInterior(ctx, app) {
  const biz = app.state.businesses.find((b) => b.id === app.interiorBizId);
  if (!biz) return;
  const it = biz.interior;
  ctx.save();
  ctx.translate(0, -TH / 2);

  // Back walls along the x = 0 and y = 0 edges.
  const wallH = 28;
  const o = toScreen(0, 0);
  const ex = toScreen(it.w, 0);
  const ey = toScreen(0, it.h);
  ctx.fillStyle = '#8c7b68';
  ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(ex.x, ex.y); ctx.lineTo(ex.x, ex.y - wallH); ctx.lineTo(o.x, o.y - wallH); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a3917c';
  ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(ey.x, ey.y); ctx.lineTo(ey.x, ey.y - wallH); ctx.lineTo(o.x, o.y - wallH); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.stroke();

  // Floor.
  for (let y = 0; y < it.h; y++) {
    for (let x = 0; x < it.w; x++) {
      drawTile(ctx, x, y, (x + y) % 2 ? '#b08455' : '#a87d4f', 'rgba(0,0,0,0.12)');
    }
  }

  // Ghost of the item being placed.
  const tool = app.tool;
  const hov = app.hoverTile;
  if (tool && tool.type && hov) {
    const [w, h] = itemSize(tool.type, tool.rot);
    const ok = canPlaceItem(it, tool.type, hov.x, hov.y, tool.rot, tool.moveId || null);
    drawFootprint(ctx, hov.x, hov.y, w, h, ok ? 'rgba(125,255,125,0.35)' : 'rgba(255,90,90,0.35)', ok ? '#7dff7d' : '#ff6b6b');
  }

  // Items, back to front.
  const items = [...it.items].sort((a, b) => {
    const [aw, ah] = itemSize(a.type, a.rot);
    const [bw, bh] = itemSize(b.type, b.rot);
    return a.x + aw + a.y + ah - (b.x + bw + b.y + bh);
  });
  for (const item of items) {
    if (tool && tool.moveId === item.id) continue;
    const [w, h] = itemSize(item.type, item.rot);
    const st = ITEM_STYLE[item.type];
    const sel = app.selectedItemId === item.id;
    const top = drawBox(ctx, item.x, item.y, w, h, st.h, st.color, { inset: 0.12, outline: sel ? '#fff' : 'rgba(0,0,0,0.4)' });
    decorate(ctx, item.type, top);
  }

  if (tool && tool.remove && hov) drawTile(ctx, hov.x, hov.y, null, '#ff6b6b');
  else if (!tool && hov && hov.x >= 0 && hov.y >= 0 && hov.x < it.w && hov.y < it.h) drawTile(ctx, hov.x, hov.y, null, 'rgba(255,255,255,0.8)');
  ctx.restore();
}
