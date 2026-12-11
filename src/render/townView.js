// Draws the town map. Reads the game state; never changes it.
import { CONFIG, BUILDING_TYPES } from '../sim/data.js';
import { drawQuarry, drawCutaway, homeRoom } from './buildingArt.js';
import { isRoad, isBuildable, buildingAt } from '../sim/town.js';
import { TH, toScreen, toTile, drawTile, drawFootprint, drawBox, drawRoof, drawGable, hash, shade, drawFlag } from './iso.js';

const TRADE_STYLE = {
  stoneworker: { wall: '#a9a39a', roof: '#646a78', h: 11 },
  woodworker: { wall: '#c99a5b', roof: '#7a4b2a', h: 11 },
  builder: { wall: '#d6bc8e', roof: '#b5442e', h: 10 },
  miner: { wall: '#8f8a82', roof: '#4d4f57', h: 8 },
  lumber: { wall: '#9c6b3e', roof: '#5e3b1f', h: 8 },
};

export function tileAtWorld(p) {
  return toTile(p.x, p.y + TH / 2);
}

export function townCenterWorld() {
  const c = toScreen(CONFIG.townCenter, CONFIG.townCenter);
  return { x: c.x, y: c.y };
}

// At this zoom and closer, buildings lose their roofs and show the rooms inside.
export const CUTAWAY_ZOOM = 4;

export function drawTown(ctx, app, zoom = 2) {
  app.close = zoom >= CUTAWAY_ZOOM;
  const s = app.state;
  const n = CONFIG.gridSize;
  ctx.save();
  ctx.translate(0, -TH / 2);

  // Ground.
  for (let d = 0; d < n * 2; d++) {
    for (let x = 0; x < n; x++) {
      const y = d - x;
      if (y < 0 || y >= n) continue;
      const v = hash(x, y);
      let c;
      if (isRoad(x, y) && isBuildable(s, x, y)) c = v < 0.5 ? '#b8925a' : '#b08a52';
      else if (isRoad(x, y) && isBuildable(s, x + 1, y) + isBuildable(s, x, y + 1) + isBuildable(s, x - 1, y) + isBuildable(s, x, y - 1) >= 1 && !outerEdge(x, y)) c = '#8f8450';
      else if (isBuildable(s, x, y)) c = v < 0.5 ? '#74a84c' : '#6ea248';
      else c = v < 0.5 ? '#4f7a38' : '#4b7435';
      if (claimTile(s, x, y)) c = v < 0.5 ? '#8a8578' : '#857f72';
      drawTile(ctx, x, y, c, 'rgba(0,0,0,0.06)');
    }
  }

  // Placement highlights.
  if (app.placing) {
    for (const p of app.placing.plots) drawTile(ctx, p.x, p.y, 'rgba(255,240,120,0.35)', 'rgba(255,240,120,0.8)');
  }

  // Objects, back to front.
  const objs = [];
  for (const b of s.buildings) objs.push({ depth: b.x + b.w - 1 + b.y + b.h - 1, b });
  for (const c of s.claims || []) objs.push({ depth: c.x + c.y + 2, claim: c });
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      if (isRoad(x, y) || isBuildable(s, x, y) || buildingAt(s, x, y) || claimTile(s, x, y)) continue;
      const v = hash(x, y, 7);
      const westy = x < CONFIG.townCenter ? 0.55 : 0.2;
      if (v < westy) objs.push({ depth: x + y, tree: { x, y, v } });
      else if (x > CONFIG.townCenter && v > 0.86) objs.push({ depth: x + y, rock: { x, y, v } });
    }
  }
  objs.sort((a, b) => a.depth - b.depth);
  for (const o of objs) {
    if (o.b) drawBuilding(ctx, s, o.b, app);
    else if (o.claim) drawClaim(ctx, s, o.claim, app);
    else if (o.tree) drawTree(ctx, o.tree);
    else drawRock(ctx, o.rock);
  }

  // Hover outline.
  if (app.hoverTile) {
    const { x, y } = app.hoverTile;
    let col = 'rgba(255,255,255,0.9)';
    if (app.placing) col = app.placing.plots.some((p) => p.x === x && p.y === y) ? '#7dff7d' : '#ff6b6b';
    const b = buildingAt(s, x, y);
    const cl = (s.claims || []).find((c) => x >= c.x && x < c.x + 2 && y >= c.y && y < c.y + 2);
    if (b && !app.placing) drawFootprint(ctx, b.x, b.y, b.w, b.h, null, col);
    else if (cl && !app.placing) drawFootprint(ctx, cl.x, cl.y, 2, 2, null, col);
    else drawTile(ctx, x, y, null, col);
  }
  ctx.restore();
}

function claimTile(s, x, y) {
  return (s.claims || []).some((c) => x >= c.x && x < c.x + 2 && y >= c.y && y < c.y + 2);
}

// A rock outcrop with a stake and a flag in the owner's colour: gold for you, blue for town rivals, red for outsiders.
function drawClaim(ctx, s, c, app) {
  const { x, y } = c;
  // Rocks along the back, pits dug into the front as the owner opens them.
  drawBox(ctx, x + 0.1, y + 0.1, 0.8, 0.7, 14, '#9a958b');
  drawBox(ctx, x + 1.0, y + 0.1, 0.85, 0.6, 10, '#8b867c');
  drawBox(ctx, x + 0.1, y + 0.9, 0.6, 0.8, 8, '#a39e93');
  const spots = [[1.0, 1.0], [1.45, 1.0], [1.0, 1.45], [1.45, 1.45], [0.75, 1.75]];
  for (let i = 0; i < Math.min(c.pits, spots.length); i++) drawFootprint(ctx, x + spots[i][0], y + spots[i][1], 0.4, 0.4, '#4a4740', 'rgba(0,0,0,0.5)');
  const mine = s.businesses.some((b) => b.owner === 'player' && b.id === c.owner);
  const col = c.owner == null ? '#e8e0c8' : mine ? '#f2c230' : typeof c.owner === 'string' ? '#c0392b' : '#4f7fbf';
  const p = toScreen(x + 1.8, y + 0.4);
  drawFlag(ctx, { x: p.x, y: p.y - 4 }, col);
  if (app.selectedClaimId === c.id) drawFootprint(ctx, x, y, 2, 2, null, '#f2c230');
}

function outerEdge(x, y) {
  return x === 0 || y === 0;
}

function drawTree(ctx, { x, y, v }) {
  const c = toScreen(x + 0.5, y + 0.5);
  const cx = Math.round(c.x + (v - 0.3) * 8);
  const cy = Math.round(c.y);
  ctx.fillStyle = '#4a3220';
  ctx.fillRect(cx - 1, cy - 6, 2, 6);
  const g = v < 0.25 ? '#2f6b2f' : '#3a7a34';
  for (let i = 0; i < 3; i++) {
    const w = 9 - i * 2;
    const top = cy - 6 - i * 5;
    ctx.beginPath();
    ctx.moveTo(cx, top - 8);
    ctx.lineTo(cx + w, top);
    ctx.lineTo(cx - w, top);
    ctx.closePath();
    ctx.fillStyle = shade(g, 1 - i * 0.08 + 0.1);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.stroke();
  }
}

function drawRock(ctx, { x, y }) {
  drawBox(ctx, x + 0.25, y + 0.3, 0.5, 0.4, 5, '#8d8a84');
}

function drawBuilding(ctx, s, b, app) {
  const sel = app.selectedBuildingId === b.id;
  if (b.type === 'market') return drawMarket(ctx, b);
  if (b.status === 'planned') {
    drawFootprint(ctx, b.x, b.y, b.w, b.h, 'rgba(120,90,50,0.55)', '#5b4022', 0.12);
    return;
  }
  const order = s.orders.find((o) => o.buildingId === b.id && o.status === 'building' && !o.expand);
  const biz = b.businessId ? s.businesses.find((x) => x.id === b.businessId) : null;
  let wall = '#d9b382';
  let roof = '#9c4a2f';
  let h = 10;
  let roofH = 8;
  let gable = false;
  if (b.type === 'townhouse') { wall = '#bdb7aa'; roof = '#5a5f73'; h = 20; roofH = 9; gable = true; }
  if (b.type === 'cottage') gable = true;
  if (biz) ({ wall, roof, h } = TRADE_STYLE[biz.trade]);

  if (order) {
    // Under construction: a partial shell with scaffold poles.
    const p = order.laborDone / order.laborNeeded;
    drawFootprint(ctx, b.x, b.y, b.w, b.h, '#7d6a4f', null, 0.12);
    const top = drawBox(ctx, b.x, b.y, b.w, b.h, Math.max(2, Math.round(h * p)), b.type === 'townhouse' ? '#bdb7aa' : '#d9b382', { inset: 0.18 });
    ctx.strokeStyle = '#5b4022';
    for (const c of [top.l, top.b, top.r]) {
      ctx.beginPath(); ctx.moveTo(c.x, c.y + 2); ctx.lineTo(c.x, c.y - 10 + Math.round(h * p)); ctx.stroke();
    }
    const base = toScreen(b.x + 0.5, b.y + 0.5);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(Math.round(base.x - 9), Math.round(base.y - h - 16), 18, 3);
    ctx.fillStyle = '#f2c230';
    ctx.fillRect(Math.round(base.x - 9), Math.round(base.y - h - 16), Math.round(18 * p), 3);
    return;
  }

  if (biz && biz.trade === 'miner') {
    drawQuarry(ctx, b, biz, { selected: sel, close: app.close });
    return;
  }

  if (app.close && b.status === 'built') {
    const room = biz ? biz.interior : homeRoom(b.type, BUILDING_TYPES[b.type].interior);
    drawCutaway(ctx, b, { room, wall, wallH: Math.min(h, 12), owned: biz && biz.owner === 'player', selected: sel });
    return;
  }

  const top = drawBox(ctx, b.x, b.y, b.w, b.h, h, wall, { inset: 0.14 });
  // Door on the left face.
  const d = toScreen(b.x + 0.14, b.y + 0.62);
  ctx.fillStyle = '#4a3220';
  ctx.fillRect(Math.round(d.x - 3), Math.round(d.y - 7), 3, 6);
  if (b.type === 'townhouse') {
    ctx.fillStyle = '#2d3140';
    const w2 = toScreen(b.x + 0.14, b.y + 0.38);
    ctx.fillRect(Math.round(w2.x - 3), Math.round(w2.y - 16), 2, 3);
  }
  const apex = gable ? (drawGable(ctx, top, roofH, roof), top.t) : drawRoof(ctx, top, roofH, roof);
  if (biz && biz.trade === 'lumber') {
    const lp = toScreen(b.x + 0.95, b.y + 0.5);
    ctx.fillStyle = '#7a5230';
    for (let i = 0; i < 3; i++) ctx.fillRect(Math.round(lp.x - 2 + i * 3), Math.round(lp.y - 4), 3, 3);
    ctx.fillRect(Math.round(lp.x - 1), Math.round(lp.y - 7), 6, 3);
  }
  if (biz && biz.owner === 'player') drawFlag(ctx, apex);
  if (sel) drawFootprint(ctx, b.x, b.y, b.w, b.h, null, '#fff');
}

function drawMarket(ctx, b) {
  drawFootprint(ctx, b.x, b.y, b.w, b.h, '#c9b48e', '#8d7a58', 0.04);
  const colors = ['#c0392b', '#2e86c1', '#d4ac0d', '#239b56'];
  const spots = [[0.2, 0.2], [1.2, 0.2], [0.2, 1.2], [1.2, 1.2]];
  spots.forEach(([dx, dy], i) => {
    const top = drawBox(ctx, b.x + dx, b.y + dy, 0.6, 0.6, 5, '#8a6a45');
    drawRoof(ctx, top, 4, colors[i]);
  });
  const w = toScreen(b.x + 1, b.y + 1);
  ctx.fillStyle = '#6c7a89';
  ctx.fillRect(Math.round(w.x - 2), Math.round(w.y - 6), 4, 4);
}

