// One shared town market. Prices float with stock: low stock, high price.
import { GOODS, GOOD_ORDER, CONFIG, TRADES, goodName } from './data.js';
import { clamp } from './rng.js';
import { appealBonus } from './interior.js';
import { addCoin, freeSpace, getCoin } from './accounts.js';

export function createMarket() {
  const goods = {};
  for (const id of GOOD_ORDER) {
    const g = GOODS[id];
    goods[id] = {
      stock: g.target, price: g.base, exact: g.base, prevPrice: g.base, history: [g.base],
      sold: 0, bought: 0, used: 0, imported: 0, exported: 0,
    };
  }
  return { goods, notes: [] };
}

export function buyPrice(state, good) {
  return state.market.goods[good].price;
}

export function sellPrice(state, good, biz) {
  const bonus = biz ? appealBonus(biz) : 0;
  const price = state.market.goods[good].price;
  // Selling always pays at least 1 coin less than buying.
  return Math.max(0, Math.min(price - 1, Math.round(price * CONFIG.marketSpread * (1 + bonus))));
}

// Goods the market does not trade are bought from the shops that sell them.
// Returns { n, from } for each shop with stock to spare.
function shopSellers(state, good, buyer) {
  const out = [];
  for (const b of state.businesses) {
    if (b === buyer || !TRADES[b.trade].outputs.includes(good)) continue;
    let spare = b.stock[good] || 0;
    if (b.owner === 'player' && state.contracts) {
      for (const c of state.contracts) if (c.status === 'active' && c.good === good) spare -= c.kind === 'contract' ? Math.max(0, c.perWeek - c.weekDelivered) : c.qty - c.delivered;
    }
    if (spare > 0) out.push({ biz: b, spare });
  }
  return out;
}

export function shopStock(state, good) {
  return shopSellers(state, good, null).reduce((a, x) => a + x.spare, 0);
}

function shopBuy(state, biz, good, qty) {
  const m = state.market.goods[good];
  const price = m.price;
  let n = Math.max(0, Math.min(Math.floor(qty), freeSpace(biz), Math.floor(getCoin(state, biz) / price)));
  let got = 0;
  for (const s of shopSellers(state, good, biz)) {
    const k = Math.min(n - got, s.spare);
    if (k <= 0) break;
    s.biz.stock[good] -= k;
    addCoin(state, s.biz, k * price, 'Shop customers');
    got += k;
  }
  if (got <= 0) return 0;
  m.used += got;
  biz.stock[good] = (biz.stock[good] || 0) + got;
  addCoin(state, biz, -got * price, `Bought ${goodName(good)}`);
  return got;
}

// Returns how many were bought (limited by market stock, coin and storage).
export function marketBuy(state, biz, good, qty) {
  if (GOODS[good].shopOnly) return shopBuy(state, biz, good, qty);
  const m = state.market.goods[good];
  const price = m.price;
  const n = Math.max(0, Math.min(
    Math.floor(qty), Math.floor(m.stock), freeSpace(biz), Math.floor(getCoin(state, biz) / price),
  ));
  if (n <= 0) return 0;
  m.stock -= n;
  m.bought += n;
  biz.stock[good] = (biz.stock[good] || 0) + n;
  addCoin(state, biz, -n * price, `Bought ${goodName(good)}`);
  return n;
}

export function marketSell(state, biz, good, qty) {
  if (GOODS[good].shopOnly) return 0;
  const n = Math.max(0, Math.min(Math.floor(qty), biz.stock[good] || 0));
  if (n <= 0) return 0;
  const m = state.market.goods[good];
  const price = sellPrice(state, good, biz);
  m.stock += n;
  m.sold += n;
  biz.stock[good] -= n;
  addCoin(state, biz, n * price, `Sold ${goodName(good)}`);
  return n;
}

// Townsfolk taking goods off the market for their own use.
export function marketConsume(state, good, qty) {
  const m = state.market.goods[good];
  const n = Math.min(Math.floor(m.stock), qty);
  m.stock -= n;
  m.used += n;
  return n;
}

// End of day: outside traders fill bad shortages or soak up gluts, then prices move.
export function updatePrices(state) {
  const notes = [];
  for (const id of GOOD_ORDER) {
    const g = GOODS[id];
    const m = state.market.goods[id];
    const share = Math.max(1, Math.round(g.target * CONFIG.traderShare));
    let ratio;
    if (g.shopOnly) {
      // Priced by what the shops hold. Empty shelves push the price up, but only so far.
      m.stock = shopStock(state, id);
      ratio = Math.pow((g.target * 1.25) / (m.stock + g.target * 0.75), CONFIG.priceElasticity);
    } else if (m.stock < g.target * 0.25) {
      m.stock += share;
      m.imported += share;
    } else if (m.stock > g.target * 2) {
      m.stock -= share;
      m.exported += share;
    }
    ratio = clamp(ratio ?? Math.pow(g.target / Math.max(m.stock, 1), CONFIG.priceElasticity), CONFIG.priceMin, CONFIG.priceMax);
    const target = g.base * ratio;
    const s = CONFIG.priceSmoothing;
    // Prices drift smoothly underneath; what people pay is the whole-coin price.
    if (m.exact == null) m.exact = m.price;
    // Kept to 6 decimals: Math.pow can differ in the last bit between browsers,
    // and replays of bug reports must come out the same everywhere.
    m.exact = Math.round(Math.max(1, m.exact * (1 - s) + target * s) * 1e6) / 1e6;
    const next = Math.round(m.exact);
    const pct = (next - m.price) / m.price;
    if (Math.abs(pct) >= CONFIG.noteThreshold) {
      notes.push({ day: state.day, good: id, pct: Math.round(pct * 100), text: priceReason(g, m, pct) });
    }
    m.prevPrice = m.price;
    m.price = next;
    m.history.push(next);
    if (m.history.length > 60) m.history.shift();
    m.sold = m.bought = m.used = m.imported = m.exported = 0;
  }
  state.market.notes = notes.concat(state.market.notes).slice(0, 40);
  return notes;
}

function priceReason(g, m, pct) {
  const dir = pct > 0 ? 'up' : 'down';
  const parts = [];
  const demand = m.bought + m.used;
  if (demand || m.sold) parts.push(`bought ${demand}, sold ${m.sold} today`);
  if (m.imported) parts.push(`outside traders brought ${m.imported}`);
  if (m.exported) parts.push(`traders carted off ${m.exported} surplus`);
  const level = m.stock < g.target * 0.5 ? 'low' : m.stock > g.target * 1.5 ? 'high' : 'normal';
  parts.push(`stock ${level} (${Math.floor(m.stock)} of ${g.target} healthy)`);
  return `${g.short} ${dir} ${Math.abs(Math.round(pct * 100))}%: ${parts.join('; ')}`;
}
