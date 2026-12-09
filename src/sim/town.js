// The town map: a grid of plots with roads, and rules for where buildings may go.
import { BUILDING_TYPES, CONFIG, CLAIMS } from './data.js';

export function isRoad(x, y) {
  return x % CONFIG.roadEvery === 0 || y % CONFIG.roadEvery === 0;
}

export function inBounds(x, y) {
  return x >= 0 && y >= 0 && x < CONFIG.gridSize && y < CONFIG.gridSize;
}

// Distance from the middle of the market square, in plots.
export function distFromCenter(x, y) {
  const c = CONFIG.townCenter;
  return Math.max(Math.abs(x + 0.5 - c), Math.abs(y + 0.5 - c));
}

export function isBuildable(state, x, y) {
  return inBounds(x, y) && distFromCenter(x, y) <= state.town.radius;
}

export function buildingAt(state, x, y) {
  for (const b of state.buildings) {
    if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b;
  }
  return null;
}

function touchesRoad(x, y, w, h) {
  for (let i = x - 1; i <= x + w; i++) {
    for (let j = y - 1; j <= y + h; j++) {
      const inside = i >= x && i < x + w && j >= y && j < y + h;
      const corner = (i === x - 1 || i === x + w) && (j === y - 1 || j === y + h);
      if (!inside && !corner && inBounds(i, j) && isRoad(i, j)) return true;
    }
  }
  return false;
}

export function canPlaceBuilding(state, type, x, y) {
  const { w, h } = BUILDING_TYPES[type];
  for (let i = x; i < x + w; i++) {
    for (let j = y; j < y + h; j++) {
      if (!inBounds(i, j)) return { ok: false, reason: 'Off the map' };
      if (isRoad(i, j)) return { ok: false, reason: 'That is a road' };
      if (!isBuildable(state, i, j)) return { ok: false, reason: 'Outside the town edge' };
      if (buildingAt(state, i, j)) return { ok: false, reason: 'Plot taken' };
      if ((state.claims || []).some((c) => i >= c.x && i < c.x + CLAIMS.size && j >= c.y && j < c.y + CLAIMS.size)) return { ok: false, reason: 'A mining claim' };
    }
  }
  if (!touchesRoad(x, y, w, h)) return { ok: false, reason: 'Needs road access' };
  return { ok: true };
}

export function validPlots(state, type) {
  const out = [];
  for (let y = 0; y < CONFIG.gridSize; y++) {
    for (let x = 0; x < CONFIG.gridSize; x++) {
      if (canPlaceBuilding(state, type, x, y).ok) out.push({ x, y });
    }
  }
  return out;
}

// Nearest free plot to the market; ties broken by a fixed spiral order so it is deterministic.
export function autoPlot(state, type) {
  const plots = validPlots(state, type);
  plots.sort((a, b) => distFromCenter(a.x, a.y) - distFromCenter(b.x, b.y) || (a.x + a.y * 31) % 7 - (b.x + b.y * 31) % 7);
  return plots[0] || null;
}

export function housing(state) {
  let n = 0;
  for (const b of state.buildings) {
    if (b.status === 'built') n += BUILDING_TYPES[b.type].housing || 0;
  }
  return n;
}

export function updateRadius(state) {
  let r = CONFIG.startRadius;
  for (const step of CONFIG.radiusSteps) if (state.town.population >= step.pop) r = Math.max(r, step.radius);
  const grew = r > state.town.radius;
  state.town.radius = r;
  return grew;
}
