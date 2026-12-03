// Isometric drawing helpers. Placeholder art: flat-shaded boxes and diamonds.
// One tile is 32 x 16 art pixels; the view scales art pixels up without smoothing.

export const TW = 32;
export const TH = 16;

export function toScreen(x, y) {
  return { x: ((x - y) * TW) / 2, y: ((x + y) * TH) / 2 };
}

export function toTile(px, py) {
  const a = px / (TW / 2);
  const b = py / (TH / 2);
  return { x: Math.floor((a + b) / 2), y: Math.floor((b - a) / 2) };
}

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f >= 1 ? v + (255 - v) * (f - 1) : v * f))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function poly(ctx, pts, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

// Corners of a footprint (x, y, w, h) in tile units, optionally inset and raised.
export function footprint(x, y, w, h, inset = 0, lift = 0) {
  const t = toScreen(x + inset, y + inset);
  const r = toScreen(x + w - inset, y + inset);
  const b = toScreen(x + w - inset, y + h - inset);
  const l = toScreen(x + inset, y + h - inset);
  return [t, r, b, l].map((p) => ({ x: p.x, y: p.y - lift }));
}

export function drawTile(ctx, x, y, fill, stroke) {
  poly(ctx, footprint(x, y, 1, 1), fill, stroke);
}

export function drawFootprint(ctx, x, y, w, h, fill, stroke, inset = 0, lift = 0) {
  poly(ctx, footprint(x, y, w, h, inset, lift), fill, stroke);
}

// A box standing on a footprint. color is the wall color; top defaults to a lighter shade.
export function drawBox(ctx, x, y, w, h, height, color, { inset = 0, lift = 0, top = null, outline = 'rgba(0,0,0,0.35)' } = {}) {
  const [t, r, b, l] = footprint(x, y, w, h, inset, lift);
  const up = (p) => ({ x: p.x, y: p.y - height });
  poly(ctx, [l, b, up(b), up(l)], shade(color, 0.78), outline);
  poly(ctx, [b, r, up(r), up(b)], shade(color, 0.6), outline);
  poly(ctx, [up(t), up(r), up(b), up(l)], top || shade(color, 1.12), outline);
  return { t: up(t), r: up(r), b: up(b), l: up(l) };
}

// A pyramid roof over the top face returned by drawBox.
export function drawRoof(ctx, top, roofH, color) {
  const apex = { x: (top.t.x + top.b.x) / 2, y: (top.t.y + top.b.y) / 2 - roofH };
  const o = 'rgba(0,0,0,0.35)';
  poly(ctx, [top.t, top.l, apex], shade(color, 1.05), o);
  poly(ctx, [top.t, top.r, apex], shade(color, 0.85), o);
  poly(ctx, [top.l, top.b, apex], shade(color, 0.95), o);
  poly(ctx, [top.b, top.r, apex], shade(color, 0.7), o);
  return apex;
}

// A ridge roof running along the x axis.
export function drawGable(ctx, top, roofH, color) {
  const midL = { x: (top.t.x + top.l.x) / 2, y: (top.t.y + top.l.y) / 2 - roofH };
  const midR = { x: (top.r.x + top.b.x) / 2, y: (top.r.y + top.b.y) / 2 - roofH };
  const o = 'rgba(0,0,0,0.35)';
  poly(ctx, [top.t, top.r, midR, midL], shade(color, 0.95), o);
  poly(ctx, [top.l, top.b, midR, midL], shade(color, 0.8), o);
  poly(ctx, [top.b, top.r, midR], shade(color, 0.6), o);
}

export function hash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function drawFlag(ctx, p, color = '#f2c230') {
  ctx.fillStyle = '#3b2a1a';
  ctx.fillRect(Math.round(p.x), Math.round(p.y) - 10, 1, 10);
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(p.x) + 1, Math.round(p.y) - 10, 5, 3);
}
