// Wires the simulation, the canvas views and the side panel together.
import * as G from './sim/game.js';
import { createView } from './render/view.js';
import { drawTown, tileAtWorld, townCenterWorld, CUTAWAY_ZOOM } from './render/townView.js';
import { drawInterior, interiorTileAtWorld, interiorCenterWorld } from './render/interiorView.js';
import { headerHtml, panelHtml, tabsHtml, esc } from './ui/panel.js';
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
  tool: null, // interior: { type, rot } | { move: true, moveId?, rot } | { remove: true }
  hoverTile: null,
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
    const t = w ? (app.scene === 'town' ? tileAtWorld(w) : interiorTileAtWorld(w)) : null;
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
    else clickInterior(interiorTileAtWorld(w), touch);
  },
});

function showTip(t, p) {
  let text = '';
  if (t && app.scene === 'town') {
    const b = app.state.buildings.find((x) => t.x >= x.x && t.x < x.x + x.w && t.y >= x.y && t.y < x.y + x.h);
    if (b) {
      const biz = b.businessId && G.getBusiness(app.state, b.businessId);
      text = biz ? `${biz.name} (${G.TRADES[biz.trade].name})` : G.BUILDING_TYPES[b.type].name;
      if (b.status !== 'built') text += b.status === 'planned' ? ', plot set aside' : ', under construction';
    }
  } else if (t && app.scene === 'interior') {
    const biz = G.getBusiness(app.state, app.interiorBizId);
    const it = biz && biz.interior.items.find((i) => {
      const [w, h] = G.itemSize(i.type, i.rot);
      return t.x >= i.x && t.x < i.x + w && t.y >= i.y && t.y < i.y + h;
    });
    if (it) text = it.type === 'station' ? G.TRADES[biz.trade].stationName : G.INTERIOR_ITEMS[it.type].name;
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
  const b = app.state.buildings.find((x) => t.x >= x.x && t.x < x.x + x.w && t.y >= x.y && t.y < x.y + x.h);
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
  const biz = G.getBusiness(app.state, bizId);
  const c = interiorCenterWorld(biz.interior);
  // Fit the whole room on screen, whatever the screen size.
  const r = canvas.getBoundingClientRect();
  const artW = (biz.interior.w + biz.interior.h) * 16 + 24;
  const artH = (biz.interior.w + biz.interior.h) * 8 + 60;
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

function clickInterior(t, touch = false) {
  const biz = G.getBusiness(app.state, app.interiorBizId);
  const tool = app.tool;
  const at = biz.interior.items.find((i) => {
    const [w, h] = G.itemSize(i.type, i.rot);
    return t.x >= i.x && t.x < i.x + w && t.y >= i.y && t.y < i.y + h;
  });
  if (!tool || biz.owner !== 'player') {
    app.selectedItemId = at ? at.id : null;
    return render();
  }
  const placing = (tool.type && !tool.moveId) || (tool.move && tool.moveId);
  if (touch && placing) {
    // On a touchscreen there is no hover, so the first tap shows where it would go.
    const same = app.pendingTap && app.pendingTap.x === t.x && app.pendingTap.y === t.y;
    if (!same) {
      app.pendingTap = t;
      app.hoverTile = t;
      view.dirty = true;
      return;
    }
    app.pendingTap = null;
  }
  if (tool.type && !tool.moveId) return result(act('placeInteriorItem', biz.id, tool.type, t.x, t.y, tool.rot));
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
    const r = act('moveInteriorItem', biz.id, tool.moveId, t.x, t.y, tool.rot);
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
    const n = fresh.filter((l) => l.kind === 'good' || l.kind === 'season' || l.kind === 'bad');
    for (const l of n.slice(0, 2)) toast(l.text, l.kind === 'bad' ? 'bad' : 'good');
    render();
  },
  hire: () => result(act('hire', focusBiz().id)),
  fire: (d) => result(act('fire', focusBiz().id, d.w ? Number(d.w) : null)),
  qFace: (d) => result(act('quarryFace', focusBiz().id, Number(d.i))),
  qDig: () => result(act('quarryDig', focusBiz().id), 'Digging started. Set one or more miners to Dig.'),
  qJob: (d) => result(act('quarryJob', focusBiz().id, Number(d.w), d.j)),
  qPay: (d) => result(act('quarryPay', focusBiz().id, d.p)),
  qAle: () => result(act('quarryAle', focusBiz().id), 'The crew cheers. Morale is up.'),
  qTrain: (d) => result(act('quarryTrain', focusBiz().id, Number(d.w)), 'Training paid for.'),
  cAccept: (d) => result(act('contractAccept', Number(d.id)), 'Contract taken.'),
  cDecline: (d) => result(act('contractDecline', Number(d.id))),
  cDeliver: (d) => result(act('contractDeliver', Number(d.id))),
  plan: (d) => result(act('changePlan', focusBiz().id, d.r, Number(d.d))),
  buy: (d) => result(act('buy', focusBiz().id, d.g, Number(d.q))),
  sell: (d) => result(act('sell', focusBiz().id, d.g, Number(d.q))),
  focus: (d) => { app.focusId = Number(d.id); render(); },
  tab: (d) => { app.tab = d.t; render(); $('#side').scrollTop = 0; },
  enter: (d) => enterBuilding(Number(d.id)),
  exit: () => exitBuilding(),
  deselect: () => { app.selectedBuildingId = null; render(); },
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
  toolNone: () => { app.tool = null; render(); },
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
  newGame() {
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
  if (el.dataset && el.dataset.act === 'qRest') result(act('quarryRestDay', focusBiz().id, el.checked));
});
document.addEventListener('keydown', (e) => {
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
  side.innerHTML = panelHtml(app);
  side.dataset.tab = app.tab;
  side.scrollTop = scroll;
  $('#tabs').innerHTML = tabsHtml(app);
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
