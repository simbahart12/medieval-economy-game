// Wires the simulation, the canvas views and the side panel together.
import * as G from './sim/game.js';
import { createView } from './render/view.js';
import { drawTown, tileAtWorld, townCenterWorld, CUTAWAY_ZOOM } from './render/townView.js';
import { drawInterior, interiorHit, cellFor, interiorCenterWorld, interiorBounds } from './render/interiorView.js';
import { headerHtml, panelHtml, tabsHtml, mapInfoHtml, gameMenuHtml, esc } from './ui/panel.js';
import * as J from './sim/journal.js';
import { initDevTools } from './ui/devtools.js';

const SAVE_KEY = 'medieval-economy-game/save';
const JOURNAL_KEY = 'medieval-economy-game/journal';

const app = {
  state: null,
  scene: 'town',
  focusId: null,
  interiorBizId: null,
  selectedBuildingId: null,
  selectedItemId: null,
  placing: null, // { label, plots, onPick(x, y) }
  tool: null, // interior: { type, rot } | { move: true, moveId?, rot } | { remove: true } | { expand: true }
  hoverTile: null,
  hoverWorld: null, // interior: the point under the pointer (the pit is drawn lower, so cells depend on the grid)
  expandPick: null, // edit mode: { part, side } of the strip picked to add
  pendingStrips: null, // edit mode: extensions already on order, by part
  tab: 'you', // phone tab
  pendingTap: null, // touch: first tap previews furniture, second tap places it
  journal: null, // every action since the journal's start save, for replaying bug reports
  errors: [], // script errors caught this session, attached to bug reports
};

// Every change to the game goes through here so it is recorded in the journal.
function act(name, ...args) {
  return J.perform(app.state, app.journal, name, args);
}

const touchFirst = window.matchMedia('(pointer: coarse)').matches;

const $ = (sel) => document.querySelector(sel);
const canvas = $('#map');
const tip = $('#tip');

let townCam = null;
const view = createView(canvas, {
  onZoom: () => render(),
  draw: (ctx) => {
    if (!app.state) return;
    if (app.scene === 'town') drawTown(ctx, app, view.zoom);
    else drawInterior(ctx, app);
  },
  onHover: (w, p) => {
    if (!app.state) return;
    if (app.scene === 'interior') {
      app.hoverWorld = w;
      view.dirty = true;
      return showTip(null, p, w);
    }
    const t = w ? tileAtWorld(w) : null;
    const changed = !t !== !app.hoverTile || (t && (t.x !== app.hoverTile.x || t.y !== app.hoverTile.y));
    app.hoverTile = t;
    if (changed) view.dirty = true;
    showTip(t, p);
  },
  onClick: (w, e) => {
    if (!app.state) return;
    tip.hidden = true;
    const touch = e && e.pointerType === 'touch';
    if (app.scene === 'town') clickTown(tileAtWorld(w));
    else clickInterior(w, touch);
  },
});

function showTip(t, p, w = null) {
  let text = '';
  if (t && app.scene === 'town') {
    const b = app.state.buildings.find((x) => t.x >= x.x && t.x < x.x + x.w && t.y >= x.y && t.y < x.y + x.h);
    if (b) {
      const biz = b.businessId && G.getBusiness(app.state, b.businessId);
      text = biz ? `${biz.name} (${G.TRADES[biz.trade].name})` : G.BUILDING_TYPES[b.type].name;
      if (b.status !== 'built') text += b.status === 'planned' ? ', plot set aside' : ', under construction';
    }
  } else if (w && app.scene === 'interior') {
    const biz = G.getBusiness(app.state, app.interiorBizId);
    const hit = biz && interiorHit(biz, w, { strips: !!(app.tool && app.tool.expand) });
    const it = hit && hit.item;
    if (it) text = it.type === 'station' ? G.TRADES[biz.trade].stationName : G.INTERIOR_ITEMS[it.type].name;
    else if (hit && hit.strip) text = `Add a ${hit.strip.side === 'x' ? 'column' : 'row'} to the ${hit.strip.part === 'pit' ? (biz.quarry ? 'pit' : 'yard') : biz.pit ? 'shop' : 'building'}`;
    else if (hit && hit.part === 'pit' && !app.tool) text = biz.quarry ? 'Quarry pit' : 'Work yard';
  }
  if (text && p) {
    tip.textContent = text;
    tip.style.left = `${p.x + 14}px`;
    tip.style.top = `${p.y + 10}px`;
    tip.hidden = false;
  } else tip.hidden = true;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  const box = $('#toasts');
  while (box.children.length > 2) box.firstChild.remove();
  setTimeout(() => el.remove(), 3000);
}

function result(r, okMsg) {
  if (r && r.ok === false && r.reason) toast(r.reason, 'bad');
  else if (r && r.ok && okMsg) toast(okMsg, 'good');
  render();
  return r;
}

// ---------- Town ----------

function clickTown(t) {
  if (app.placing) {
    if (app.placing.plots.some((p) => p.x === t.x && p.y === t.y)) {
      const pick = app.placing.onPick;
      app.placing = null;
      pick(t.x, t.y);
    } else toast('Pick one of the highlighted plots.', 'bad');
    return;
  }
  const claim = G.claims.at(app.state, t.x, t.y);
  if (claim) {
    app.selectedClaimId = claim.id;
    app.selectedBuildingId = null;
    render();
    $('#side').scrollTop = 0;
    return;
  }
  app.selectedClaimId = null;
  const b = app.state.buildings.find((x) => t.x >= x.x && t.x < x.x + x.w && t.y >= x.y && t.y < x.y + x.h);
  if (b && b.type === 'market') {
    app.selectedBuildingId = null;
    app.tab = 'market';
    render();
    $('#side').scrollTop = 0;
    return;
  }
  if (b && b.businessId && b.status === 'built') {
    enterBuilding(b.businessId);
  } else {
    app.selectedBuildingId = b ? b.id : null;
    render();
  }
}

function startPlacing(label, type, onPick) {
  const plots = G.validPlots(app.state, type);
  if (!plots.length) return toast('No free plots. The town needs to grow first.', 'bad');
  app.placing = { label, plots, onPick };
  app.selectedBuildingId = null;
  render();
  $('#side').scrollTop = 0;
}

function enterBuilding(bizId) {
  townCam = { ...view.cam, zoom: view.zoom };
  app.scene = 'interior';
  app.interiorBizId = bizId;
  app.tool = null;
  app.selectedItemId = null;
  app.placing = null;
  app.expandPick = null;
  app.hoverWorld = null;
  const biz = G.getBusiness(app.state, bizId);
  const c = interiorCenterWorld(biz);
  // Fit the whole room (and pit) on screen, whatever the screen size.
  const r = canvas.getBoundingClientRect();
  const bounds = interiorBounds(biz);
  const artW = (bounds.w + bounds.h) * 16 + 24;
  const artH = (bounds.w + bounds.h) * 8 + 60;
  view.setZoom(Math.max(1, Math.min(4, Math.floor(Math.min(r.width / artW, r.height / artH)))));
  view.center(c.x, c.y - 10);
  render();
  $('#side').scrollTop = 0;
}

function exitBuilding() {
  app.scene = 'town';
  app.tool = null;
  if (townCam) {
    view.setZoom(townCam.zoom);
    view.center(townCam.x, townCam.y);
  }
  render();
}

// ---------- Interior ----------

function clickInterior(w, touch = false) {
  const biz = G.getBusiness(app.state, app.interiorBizId);
  const tool = app.tool;
  if (tool && tool.expand) {
    const hit = interiorHit(biz, w, { strips: true });
    app.expandPick = hit && hit.strip ? { part: hit.strip.part, side: hit.strip.side } : null;
    return render();
  }
  const hit = interiorHit(biz, w);
  const at = hit && hit.item;
  if (tool && tool.door) {
    if (!hit || hit.part !== 'floor') return;
    if (hit.x !== 0) return toast(touchFirst ? 'Tap a spot along the left wall for the door.' : 'Click a spot along the left wall for the door.', 'bad');
    const r = act('moveDoor', biz.id, hit.y);
    if (r.ok) app.tool = null;
    return result(r, 'Door moved.');
  }
  if (!tool || biz.owner !== 'player') {
    app.selectedItemId = at ? at.id : null;
    return render();
  }
  const placing = (tool.type && !tool.moveId) || (tool.move && tool.moveId);
  const cell = placing ? cellFor(biz, w, tool.type) : null;
  if (touch && placing) {
    // On a touchscreen there is no hover, so the first tap shows where it would go.
    const key = cell ? `${cell.x},${cell.y}` : '';
    if (app.pendingTap !== key) {
      app.pendingTap = key;
      app.hoverWorld = w;
      view.dirty = true;
      return;
    }
    app.pendingTap = null;
  }
  if (tool.type && !tool.moveId) {
    const r = act('placeInteriorItem', biz.id, tool.type, cell.x, cell.y, tool.rot);
    if (r.ok && r.spent) {
      const d = G.dateInfo(app.state);
      const due = biz.wagesOwed + G.quarry.dailyWage(biz) * d.daysToWages;
      const low = app.state.player.coin < due;
      toast(`Placed. Bought materials for ${r.spent} coin; ${app.state.player.coin} left.${low ? ` Wages of ${due} are due in ${d.daysToWages} day${d.daysToWages === 1 ? '' : 's'}!` : ''}`, low ? 'bad' : 'good');
    }
    return result(r);
  }
  if (tool.remove) {
    if (!at) return;
    return result(act('removeInteriorItem', biz.id, at.id));
  }
  if (tool.move) {
    if (!tool.moveId) {
      if (!at) return;
      app.tool = { move: true, moveId: at.id, type: at.type, rot: at.rot };
      return render();
    }
    const r = act('moveInteriorItem', biz.id, tool.moveId, cell.x, cell.y, tool.rot);
    if (r.ok) app.tool = { move: true, rot: 0 };
    return result(r);
  }
}

function rotate() {
  if (app.tool && (app.tool.type || app.tool.moveId)) {
    app.tool.rot = (app.tool.rot + 1) % 2;
    view.dirty = true;
  }
}

// ---------- Panel actions ----------

function quarryBiz() {
  return G.playerBusinesses(app.state).find((b) => b.quarry) || { id: -1 };
}

function focusBiz() {
  const mine = G.playerBusinesses(app.state);
  return mine.find((b) => b.id === app.focusId) || mine[0];
}

const actions = {
  endDay() {
    const prevTop = app.state.log[0];
    act('endDay');
    save();
    const fresh = app.state.log.slice(0, Math.max(0, app.state.log.indexOf(prevTop)));
    const n = fresh.filter((l) => ['good', 'season', 'bad', 'offer'].includes(l.kind));
    for (const l of n.slice(0, 2)) toast(l.text, l.kind === 'bad' ? 'bad' : l.kind === 'offer' ? 'offer' : 'good');
    render();
  },
  hire: () => result(act('hire', focusBiz().id)),
  fire: (d) => result(act('fire', focusBiz().id, d.w ? Number(d.w) : null)),
  qFace: (d) => result(act('quarryFace', focusBiz().id, Number(d.i), d.s || null)),
  qDig: (d) => result(act('quarryDig', focusBiz().id, d.s || null), 'Digging started. Set one or more miners to Dig.'),
  buyRank: (d) => result(act('buyRank', Number(d.id)), 'Rank bought.'),
  cBuy: (d) => result(act('claimBuy', quarryBiz().id, d.c), 'Claim bought. Send miners there from the crew list.'),
  cPit: (d) => result(act('claimPit', quarryBiz().id, d.c), 'A new pit is open. It has room for more miners.'),
  qJob: (d) => result(act('quarryJob', focusBiz().id, Number(d.w), d.j)),
  qPay: (d) => result(act('quarryPay', focusBiz().id, d.p)),
  qMend: () => result(act('quarryMend', focusBiz().id), 'Tools mended.'),
  qShore: (d) => result(act('quarryShore', quarryBiz().id, d.s || null), 'The pit is shored up.'),
  cPump: (d) => result(act('claimPump', quarryBiz().id, d.c), 'A pump is working at the claim.'),
  qAle: () => result(act('quarryAle', focusBiz().id), 'The crew cheers. Morale is up.'),
  cmAccept: (d) => result(act('commissionAccept', focusBiz().id, Number(d.id)), 'Commission accepted.'),
  gwDeliver: (d) => result(act('greatWorkDeliver', focusBiz().id, d.g, Number(d.q)), 'Delivered.'),
  cmDecline: (d) => result(act('commissionDecline', focusBiz().id, Number(d.id))),
  mMend: () => result(act('masonMend', focusBiz().id), 'Tools sharpened.'),
  mTools: (d) => result(act('masonTools', focusBiz().id, d.t), 'New tools bought.'),
  mBench: (d) => result(act('masonBench', app.interiorBizId, Number(d.id)), 'Bench upgraded.'),
  mSupply: (d) => result(act('masonSupply', focusBiz().id, d.g, Number(d.q)), Number(d.q) ? 'Standing order set. The first load is here.' : 'Order cancelled.'),
  qTrain: (d) => result(act('quarryTrain', focusBiz().id, Number(d.w)), 'Training paid for.'),
  cAccept: (d) => result(act('contractAccept', Number(d.id)), 'Job taken. Stone is handed over each evening.'),
  cDecline: (d) => result(act('contractDecline', Number(d.id))),
  cDeliver: (d) => result(act('contractDeliver', Number(d.id))),
  plan: (d) => result(act('changePlan', focusBiz().id, d.r, Number(d.d))),
  buy: (d) => result(act('buy', focusBiz().id, d.g, Number(d.q))),
  sell: (d) => result(act('sell', focusBiz().id, d.g, Number(d.q))),
  focus: (d) => { app.focusId = Number(d.id); render(); },
  tab: (d) => { app.tab = d.t; render(); $('#side').scrollTop = 0; },
  sub: (d) => { app.tab = 'you'; app.sub = d.s; render(); $('#side').scrollTop = 0; },
  enter: (d) => enterBuilding(Number(d.id)),
  exit: () => exitBuilding(),
  deselect: () => { app.selectedBuildingId = null; app.selectedClaimId = null; render(); },
  cancelPlacing: () => { app.placing = null; render(); },
  takeOrder(d) {
    const order = app.state.orders.find((o) => o.id === Number(d.id));
    const builder = G.playerBusinesses(app.state).find((b) => G.TRADES[b.trade].kind === 'build');
    if (!order || !builder) return;
    if (order.buildingId) return result(act('playerAcceptOrder', order.id, builder.id), 'Order taken.');
    startPlacing(`Where should the new ${G.BUILDING_TYPES[order.type].name.toLowerCase()} go?`, order.type, (x, y) => {
      result(act('playerAcceptOrder', order.id, builder.id, x, y), `Order taken. You were paid a deposit of ${Math.round(order.payment * G.CONFIG.orderDeposit)} coin.`);
    });
  },
  commission() {
    const trade = $('#commissionTrade').value;
    startPlacing(`Where should your new ${G.TRADES[trade].site.toLowerCase()} go?`, 'workshop', (x, y) => {
      result(act('commissionWorkshop', trade, x, y), 'Workshop ordered. It is on the notice board for the builder.');
    });
  },
  tool: (d) => { app.tool = { type: d.t, rot: 0 }; app.pendingTap = null; render(); if (touchFirst) toast('Tap the floor to preview, then tap again to place.'); },
  toolMove: () => { app.tool = { move: true, rot: 0 }; render(); },
  toolRemove: () => { app.tool = { remove: true }; render(); },
  toolNone: () => { app.tool = null; app.expandPick = null; render(); },
  toolDoor: () => { app.tool = { door: true }; render(); toast(touchFirst ? 'Tap a spot along the left wall for the door.' : 'Click a spot along the left wall for the door.'); },
  layoutView: () => { app.layoutView = !app.layoutView; render(); },
  toolExpand: () => {
    app.tool = { expand: true };
    app.expandPick = null;
    render();
    toast(touchFirst ? 'Tap a blue strip to see what it costs.' : 'Click a blue strip to see what it costs.');
  },
  expandPick: (d) => { app.tool = { expand: true }; app.expandPick = { part: d.p, side: d.s }; render(); },
  expandOrder() {
    const p = app.expandPick;
    if (!p) return;
    const r = act('requestExpansion', app.interiorBizId, p.part, p.side);
    if (r.ok) app.expandPick = null;
    result(r, 'Extension ordered. It is on the notice board for the builders.');
  },
  rotate: () => rotate(),
  exportSave() {
    const blob = new Blob([G.saveToJson(app.state)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `medieval-economy-day-${app.state.day}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  importSave() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      try {
        start(G.loadFromJson(await input.files[0].text()));
        toast('Save loaded.', 'good');
      } catch (e) {
        toast(e.message, 'bad');
      }
    };
    input.click();
  },
  menu() {
    $('#menuBox').innerHTML = gameMenuHtml();
    $('#gameMenu').hidden = false;
  },
  menuClose() {
    $('#gameMenu').hidden = true;
  },
  newGame() {
    $('#gameMenu').hidden = true;
    if (app.state) save(); // keep anything done today, so Continue picks up right here
    showStart();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'INPUT' || el.disabled) return;
  const fn = actions[el.dataset.act];
  if (fn) fn(el.dataset);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.act === 'flag') result(act('setFlag', focusBiz().id, el.dataset.f, el.checked));
  if (el.dataset && el.dataset.act === 'mktQ') {
    app.mktQuality = { ...(app.mktQuality || {}), [el.dataset.r]: el.value };
    render();
  }
  if (el.dataset && el.dataset.act === 'qCare') result(act('quarryAutoCare', focusBiz().id, el.checked));
  if (el.dataset && el.dataset.act === 'qSite') result(act('quarrySite', quarryBiz().id, Number(el.dataset.w), el.value || null));
  if (el.dataset && el.dataset.act === 'qRest') result(act('quarryRestDay', focusBiz().id, el.checked));
});
// Clicking the dark backdrop, Escape, or opening a dev screen closes the menu.
$('#gameMenu').addEventListener('click', (e) => {
  if (e.target === e.currentTarget || e.target.closest('[data-dev], [data-act="importSave"], [data-act="exportSave"]')) $('#gameMenu').hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#gameMenu').hidden) { $('#gameMenu').hidden = true; return; }
  if (!app.state || e.target.closest('input, select, textarea') || document.querySelector('.overlay:not([hidden])')) return;
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); actions.endDay(); }
  if (e.key === 'r' || e.key === 'R') rotate();
  if (e.key === 'Escape') {
    if (app.placing) actions.cancelPlacing();
    else if (app.tool) actions.toolNone();
    else if (app.scene === 'interior') exitBuilding();
  }
});
$('#zoomIn').onclick = () => view.setZoom(view.zoom + 1);
$('#zoomOut').onclick = () => view.setZoom(view.zoom - 1);

// ---------- Rendering the HTML parts ----------

function render() {
  if (!app.state) return;
  $('#top').innerHTML = headerHtml(app);
  const side = $('#side');
  const scroll = side.scrollTop;
  // Keep open "How it works" notes open across redraws (matched by their place in the panel).
  const openHelp = [...side.querySelectorAll('details.help')].map((d) => d.open);
  side.innerHTML = panelHtml(app);
  side.querySelectorAll('details.help').forEach((d, i) => { if (openHelp[i]) d.open = true; });
  side.dataset.tab = app.tab;
  side.scrollTop = scroll;
  $('#tabs').innerHTML = tabsHtml(app);
  const info = mapInfoHtml(app);
  $('#mapInfo').innerHTML = info;
  $('#mapInfo').hidden = !info;
  if (app.scene === 'interior') {
    app.pendingStrips = {};
    for (const part of ['floor', 'pit']) {
      const o = G.pendingExpansion(app.state, app.interiorBizId, part);
      if (o) app.pendingStrips[part] = { side: o.expand.side, status: o.status };
    }
  }
  $('#tabs').hidden = app.scene === 'interior';
  $('#sceneLabel').textContent = app.scene === 'interior'
    ? `Inside: ${G.getBusiness(app.state, app.interiorBizId).name}`
    : app.placing ? 'Choose a plot' : view.zoom >= CUTAWAY_ZOOM ? (touchFirst ? 'Tap a building to open it.' : 'Click a building to open it.') : touchFirst ? 'Pinch to zoom in and see inside. Tap a building to open it.' : 'Scroll to zoom in and see inside. Click a building to open it.';
  view.dirty = true;
}

// ---------- Saving and starting ----------

function save() {
  try {
    const json = G.saveToJson(app.state);
    localStorage.setItem(SAVE_KEY, json);
    if (app.journal) localStorage.setItem(JOURNAL_KEY, JSON.stringify({ ...app.journal, end: J.stateHash(json) }));
  } catch { /* storage may be blocked */ }
}

// The saved journal is only used if it ends exactly at the saved game.
function loadJournal(state) {
  try {
    const j = JSON.parse(localStorage.getItem(JOURNAL_KEY));
    if (j && j.v === 1 && j.end === J.stateHash(state)) { delete j.end; return j; }
  } catch { /* fall through */ }
  return J.newJournal(state);
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? G.loadFromJson(raw) : null;
  } catch {
    return null;
  }
}

function start(state, journal = null) {
  app.state = state;
  app.journal = journal || J.newJournal(state);
  app.scene = 'town';
  app.focusId = G.playerBusinesses(state)[0]?.id ?? null;
  app.placing = null;
  app.tool = null;
  app.selectedBuildingId = null;
  app.selectedClaimId = null;
  $('#start').hidden = true;
  const c = townCenterWorld();
  view.setZoom(2);
  view.center(c.x, c.y);
  save();
  render();
}

function showStart() {
  const saved = loadSaved();
  $('#start').hidden = false;
  $('#roles').innerHTML = G.TRADE_ORDER.map((t) => {
    const tr = G.TRADES[t];
    return `<button class="role" data-role="${t}"><b>${esc(tr.name)}</b><span>${esc(tr.blurb)}</span><span class="muted">Start with ${tr.startWorkers} workers and ${G.CONFIG.startCoin} coin</span></button>`;
  }).join('');
  $('#continue').hidden = !saved;
  if (saved) {
    const d = G.dateInfo(saved);
    $('#continue').textContent = `Continue: ${G.TRADES[saved.player.trade].name}, ${d.season} day ${d.dayOfSeason}`;
    $('#continue').onclick = () => start(saved, loadJournal(saved));
  }
}

$('#roles').addEventListener('click', (e) => {
  const b = e.target.closest('[data-role]');
  if (b) start(G.newGame({ trade: b.dataset.role }));
});

const dev = initDevTools({ app, act, render, toast, start, save });
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-dev]');
  if (el && !el.disabled) dev.handle(el.dataset.dev, el.dataset, el);
});

showStart();
