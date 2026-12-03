// Seeded random numbers. The seed lives in the game state, so a saved game
// replays exactly the same way.

export function rngNext(state) {
  let t = (state.rngSeed = (state.rngSeed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function rngInt(state, n) {
  return Math.floor(rngNext(state) * n);
}

export function round1(n) {
  return Math.round(n * 10) / 10;
}

export function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
