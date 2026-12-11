// The side panel: plain HTML built from the game state.
// Buttons carry data-act attributes; main.js turns clicks into game actions.
import * as G from '../sim/game.js';

const TOUCH = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
const { GOODS, GOOD_ORDER, TRADES, RECIPES, BUILDING_TYPES, INTERIOR_ITEMS, CONFIG, goodName } = G;

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const goodsList = (obj) => Object.entries(obj).filter(([, q]) => q).map(([g, q]) => `${q} ${goodName(g)}`).join(', ');

export function headerHtml(app) {
  const s = app.state;
  const d = G.dateInfo(s);
  const coinCls = s.player.coin < 0 ? 'bad' : '';
  return `
    <div class="brand">Medieval Economy Game</div>
    <nav class="topnav" aria-label="Panel sections">${tabsHtml(app)}</nav>
    <div class="stat"><span class="lbl">${esc(d.season)}, year ${d.year}</span><b>Day ${d.dayOfSeason}</b></div>
    <div class="stat"><span class="lbl">Coin</span><b class="${coinCls}">${fmt(s.player.coin)}</b></div>
    <div class="stat hide-sm"><span class="lbl">Net worth</span><b>${fmt(G.netWorth(s))}</b></div>
    <div class="stat hide-sm"><span class="lbl">Town</span><b>${s.town.population} people</b></div>
    <button class="menu-btn" data-act="menu" title="Main menu" aria-label="Main menu">☰<span class="menu-word"> Menu</span></button>
    <button class="report-btn" data-dev="openReport" title="Report a bug or suggest an idea" aria-label="Report a bug or idea">Report</button>
    <button class="primary" data-act="endDay" ${s.player.gameOver ? 'disabled' : ''} title="Space">End day</button>`;
}

// The panel's tabs: in the top bar on desktop, in a bar under the map on phones.
export function tabsHtml(app) {
  if (app.scene === 'interior') return '';
  const open = G.activeOrders(app.state).filter((o) => o.status === 'open').length;
  const offers = offersWaiting(app.state);
  const tabs = [['you', offers ? `Business <span class="badge">${offers}</span>` : 'Business'], ['market', 'Market'], ['orders', open ? `Orders (${open})` : 'Orders'], ['town', 'Town']];
  return tabs.map(([id, label]) => `<button class="${app.tab === id ? 'on' : ''}" data-act="tab" data-t="${id}">${label}</button>`).join('');
}

export function panelHtml(app) {
  if (app.scene === 'interior') return interiorPanel(app);
  const s = app.state;
  const parts = [];
  if (s.player.gameOver) parts.push(`<section class="card bad"><h2>Game over</h2><p>You went bankrupt. Start a new game from the Game section below.</p></section>`);
  if (app.placing) parts.push(placingCard(app));
  const tab = (html, t) => html.replace('<section ', `<section data-tab="${t}" `);
  const focus = focusBiz(app);
  if (focus && focus.quarry) {
    // A quarry has a lot going on: one sub-tab at a time.
    const sub = QUARRY_SUBS.some(([k]) => k === app.sub) ? app.sub : 'overview';
    const offers = offersWaiting(s);
    parts.push(tab(`<section class="subtabs">${QUARRY_SUBS.map(([k, label]) => `<button class="${sub === k ? 'on' : ''}" data-act="sub" data-s="${k}">${label}${k === 'jobs' && offers ? ` <span class="badge">${offers}</span>` : ''}</button>`).join('')}</section>`, 'you'));
    if (offers && sub !== 'jobs') parts.push(tab(`<section class="banner"><span><b>${offers} new stone job${offers === 1 ? '' : 's'}</b> waiting for an answer.</span><button class="sm primary" data-act="sub" data-s="jobs">See jobs</button></section>`, 'you'));
    if (sub === 'overview') {
      parts.push(tab(businessCard(app), 'you'));
      parts.push(tab(ledgerCard(app), 'you'));
    } else if (sub === 'crew') parts.push(tab(`<section class="card"><h2>Crew</h2>${quarryWork(app, focus, 'crew')}</section>`, 'you'));
    else if (sub === 'pit') parts.push(tab(`<section class="card"><h2>The town pit</h2>${quarryWork(app, focus, 'pit')}</section>`, 'you'));
    else if (sub === 'claims') parts.push(tab(claimsCard(app), 'you'));
    else parts.push(tab(contractsCard(app), 'you'));
  } else if (focus && focus.crew && G.mason.isMason(focus)) {
    const sub = MASON_SUBS.some(([k]) => k === app.sub) ? app.sub : 'overview';
    const offers = (focus.commissions || []).filter((c) => c.status === 'offered').length;
    parts.push(tab(`<section class="subtabs">${MASON_SUBS.map(([k, label]) => `<button class="${sub === k ? 'on' : ''}" data-act="sub" data-s="${k}">${label}${k === 'jobs' && offers ? ` <span class="badge">${offers}</span>` : ''}</button>`).join('')}</section>`, 'you'));
    if (offers && sub !== 'jobs') parts.push(tab(`<section class="banner"><span><b>${offers} new commission${offers === 1 ? '' : 's'}</b> waiting for an answer.</span><button class="sm primary" data-act="sub" data-s="jobs">See jobs</button></section>`, 'you'));
    if (sub === 'crew') parts.push(tab(`<section class="card"><h2>Crew</h2>${crewHtml(app, focus)}</section>`, 'you'));
    else if (sub === 'cutting') parts.push(tab(`<section class="card"><h2>Cutting</h2>${masonPlan(app, focus)}</section>`, 'you'));
    else if (sub === 'carving') parts.push(tab(`<section class="card"><h2>Carving</h2>${masonCarving(app, focus)}</section>`, 'you'));
    else if (sub === 'jobs') {
      parts.push(tab(`<section class="card"><h2>Commissions</h2>${masonJobs(app, focus)}</section>`, 'you'));
      parts.push(tab(`<section class="card"><h2>Great works</h2>${greatWorksCard(app, focus)}</section>`, 'you'));
    }
    else if (sub === 'tools') {
      parts.push(tab(`<section class="card"><h2>Tools</h2>${masonTools(app, focus)}</section>`, 'you'));
      parts.push(tab(`<section class="card"><h2>Stone deliveries</h2>${masonSupply(app, focus)}</section>`, 'you'));
    }
    else {
      parts.push(tab(businessCard(app), 'you'));
      parts.push(tab(ledgerCard(app), 'you'));
    }
  } else {
    parts.push(tab(businessCard(app), 'you'));
    parts.push(tab(ledgerCard(app), 'you'));
  }
  parts.push(tab(marketCard(app), 'market'));
  parts.push(tab(boardCard(app), 'market'));
  parts.push(tab(noticeCard(app), 'orders'));
  parts.push(tab(townCard(app), 'town'));
  parts.push(tab(logCard(app), 'town'));
  return parts.join('');
}

const MASON_SUBS = [['overview', 'Overview'], ['crew', 'Crew'], ['cutting', 'Cutting'], ['carving', 'Carving'], ['jobs', 'Jobs'], ['tools', 'Tools']];
const QUARRY_SUBS = [['overview', 'Overview'], ['crew', 'Crew'], ['pit', 'Pit'], ['claims', 'Claims'], ['jobs', 'Jobs']];

function focusBiz(app) {
  const mine = G.playerBusinesses(app.state);
  return mine.find((b) => b.id === app.focusId) || mine[0];
}

// Explanations stay one tap away instead of filling the panel.
function help(html, label = 'How it works') {
  return `<details class="help"><summary>${label}</summary><p>${html}</p></details>`;
}

// What you clicked on the map, shown in a box over the map.
export function mapInfoHtml(app) {
  if (app.scene === 'interior' || !app.state) return '';
  if (app.selectedClaimId) return claimCard(app, app.selectedClaimId, true);
  if (app.selectedBuildingId) return selectedCard(app);
  return '';
}

function placingCard(app) {
  return `<section class="card hl"><h2>Choose a plot</h2>
    <p>${esc(app.placing.label)} Click a highlighted plot on the map. Plots need road access and must be inside the town edge.</p>
    <button data-act="cancelPlacing">Cancel</button></section>`;
}

function selectedCard(app) {
  const s = app.state;
  const b = G.getBuilding(s, app.selectedBuildingId);
  if (!b) return '';
  const bt = BUILDING_TYPES[b.type];
  let body = '';
  const order = s.orders.find((o) => o.buildingId === b.id && o.status !== 'done' && o.status !== 'expired');
  if (b.type === 'market') body = '<p>Everyone buys and sells here. Prices are on the market board.</p>';
  else if (b.status === 'planned') body = `<p>Plot set aside. ${order && order.status === 'open' ? 'Waiting for a builder to take the order.' : 'Waiting for the builder to gather materials.'}</p>`;
  else if (b.status === 'construction' && order) body = `<p>Under construction: ${Math.round((order.laborDone / order.laborNeeded) * 100)}% done.</p>`;
  else if (bt.housing) body = `<p>Home for ${bt.housing} townsfolk.</p>`;
  return `<section class="card"><button class="close" data-act="deselect" aria-label="Close">×</button><h2>${esc(bt.name)}</h2>${body}</section>`;
}

function businessCard(app) {
  const s = app.state;
  const mine = G.playerBusinesses(s);
  const biz = mine.find((b) => b.id === app.focusId) || mine[0];
  if (!biz) return '';
  const t = TRADES[biz.trade];
  const slots = G.workerSlots(biz);
  const d = G.dateInfo(s);
  const tabs = mine.length > 1
    ? `<div class="tabs">${mine.map((b) => `<button class="${b.id === biz.id ? 'on' : ''}" data-act="focus" data-id="${b.id}">${esc(TRADES[b.trade].site)}</button>`).join('')}</div>`
    : '';
  let work = '';
  if (t.quarry && biz.quarry) {
    work = quarryWork(app, biz, 'overview');
  } else if (biz.crew && G.mason.isMason(biz)) {
    const plan = t.recipes.filter((r) => biz.plan[r]).map((r) => `${biz.plan[r]} ${goodName(Object.keys(RECIPES[r].outputs)[0])}`).join(', ') || 'nothing';
    const cust = biz.lastReport.customers;
    work = `<div class="row"><span>Masons <b>${biz.workers}</b> of ${G.workerSlots(biz)}</span><button class="sm" data-act="sub" data-s="crew">Crew</button></div>
      <div class="row"><span>Cutting a day: ${esc(plan)} <span class="muted">(work ${G.planLabor(biz)} of ${G.laborCapacity(biz)})</span></span><button class="sm" data-act="sub" data-s="cutting">Cutting</button></div>
      ${biz.tools && biz.tools.cond < G.MASON.tools.blunt ? '<p class="warn">Tools are blunt. Sharpen them on the Tools tab.</p>' : ''}
      <p class="muted">Shop: about ${fmt(G.customersExpected(biz))} customers a day for better blocks${cust ? `; yesterday ${cust.came} came and ${cust.served} bought` : ''}.</p>`;
  } else if (t.kind === 'extract') {
    const [g, per] = Object.entries(t.yieldPerWorker)[0];
    work = `<p>Each worker digs ${per} ${goodName(g)} a day. Today: about ${per * biz.workers}.</p>`;
  } else if (t.kind === 'craft') {
    const used = G.planLabor(biz);
    const cap = G.laborCapacity(biz);
    work = `<h3>Daily plan <span class="muted">work ${used} of ${cap}</span></h3><table class="plan">${t.recipes.map((r) => {
      const rec = RECIPES[r];
      return `<tr><td>${esc(rec.name)}<div class="muted">${goodsList(rec.inputs)} → ${goodsList(rec.outputs)} · ${rec.labor} work</div></td>
        <td class="num"><button class="sm" data-act="plan" data-r="${r}" data-d="-1">−</button> <b>${biz.plan[r] || 0}</b> <button class="sm" data-act="plan" data-r="${r}" data-d="1">+</button></td></tr>`;
    }).join('')}</table>`;
  } else {
    work = builderWork(app, biz);
  }
  const rep = biz.lastReport;
  const made = goodsList(rep.made);
  const usedG = goodsList(rep.used);
  const stock = GOOD_ORDER.filter((g) => biz.stock[g]).map((g) => `${biz.stock[g]} ${goodName(g)}`).join(', ') || 'empty';
  return `<section class="card">
    ${tabs}
    <h2>${esc(biz.name)} <span class="tag">${esc(t.name)}</span></h2>
    ${rep.note ? `<p class="warn">${esc(rep.note)}</p>` : ''}
    ${rankBlock(app, biz)}
    ${biz.crew ? '' : hireRow(app, biz)}
    ${work}
    <p><b>Yesterday:</b> ${t.kind === 'build' ? esc(rep.work || 'no building work') : made ? `made ${made}` : 'made nothing'}${usedG ? `; used ${usedG}` : ''}.</p>
    <p><b>Storage</b> ${G.storageUsed(biz)} / ${G.storageCap(biz)}: ${stock}</p>
    ${t.kind === 'extract' ? '' : `<label class="chk"><input type="checkbox" data-act="flag" data-f="autoBuy" ${biz.autoBuy ? 'checked' : ''}> ${t.kind === 'build' ? 'Buy materials for my projects automatically' : 'Buy inputs for my plan automatically'}</label>`}
    ${t.outputs.length ? `<label class="chk"><input type="checkbox" data-act="flag" data-f="autoSell" ${biz.autoSell ? 'checked' : ''}> Sell what I make at the end of each day</label>` : ''}
    <button data-act="enter" data-id="${biz.id}">Enter building</button>
  </section>`;
}

// Rank: where you stand in your profession, what the next rank needs, buying in, and the royalty.
function hireRow(app, biz) {
  const s = app.state;
  const d = G.dateInfo(s);
  return `<div class="row"><span>Workers <b>${biz.workers}</b> of ${G.workerSlots(biz)} places</span>
      <span><button class="sm" data-act="hire">Hire</button>${biz.crew ? '' : ' <button class="sm" data-act="fire">Let go</button>'}</span></div>
    <p class="muted">${G.laborPool(s)} townsfolk looking for work. Wages ${fmt(G.quarry.dailyWage(biz) / Math.max(biz.workers, 1))} coin a day each, paid in ${d.daysToWages} day${d.daysToWages === 1 ? '' : 's'} (${fmt(biz.wagesOwed + G.quarry.dailyWage(biz) * d.daysToWages)} due).</p>`;
}

function rankBlock(app, biz) {
  const s = app.state;
  const R = G.ranks;
  const rank = biz.rank || 1;
  const p = R.progress(s, biz);
  const q = R.buyQuote(s, biz);
  const roy = R.royalty(biz, s);
  const steps = [1, 2, 3, 4, 5].map((i) => `<span class="pip ${i <= rank ? 'on' : ''}" title="${esc(R.name(biz, i))}"></span>`).join('');
  const needs = p ? `<ul class="needs">${p.items.map((i) => `<li class="${i.ok ? 'ok' : ''}">${i.ok ? '✓' : '○'} ${esc(i.text)} <span class="muted">(${esc(i.have)})</span></li>`).join('')}</ul>` : '';
  return `<div class="rank"><div class="row"><span><b>Rank ${rank}: ${esc(R.name(biz))}</b></span><span class="pips">${steps}</span></div>
    ${p ? `<p class="muted">Next: ${esc(R.name(biz, p.next))}</p>${needs}` : '<p class="muted">The top of your trade.</p>'}
    ${q.ok ? `<div class="row"><span class="muted">Or buy in now: someone in this trade ranks high enough.</span><button class="sm" data-act="buyRank" data-id="${biz.id}">Buy rank ${q.next} · ${q.price}</button></div>` : ''}
    <p class="muted">Lord's royalty: ${roy} coin a week.</p>
    ${help(`Ranks are earned at the end of a week once everything on the list is met. You can buy in part way up if another owner in your trade ranks high enough. The lord's royalty goes up with your rank${G.quarry.ownedClaims(s, biz).length ? ', plus 5 for each claim and each pit in it' : ''}.`, 'About ranks')}</div>`;
}

function quarryWork(app, biz, part = 'all') {
  const s = app.state;
  const q = biz.quarry;
  const Qc = G.QUARRY;
  const face = G.quarry.faceInfo(biz);
  const pct = (x) => `${Math.round(x * 100)}%`;
  const fc = G.quarry.forecast(s, biz, 'all');
  const fcText = stoneText(fc) || 'nothing';
  const road = stoneText(G.quarry.onTheRoad(biz));
  const claimed = G.quarry.ownedClaims(s, biz);
  const { layers, dig } = siteLayers(biz, q, null);

  // The crew.
  const rest = G.quarry.isRestDay(s, biz);
  const crew = biz.crew.map((w) => {
    const lv = G.quarry.levelInfo(w);
    const m = Math.round(w.morale);
    const site = G.quarry.siteOf(s, biz, w.site ?? null);
    const where = claimed.length ? `<select data-act="qSite" data-w="${w.id}">${G.quarry.sitesOf(s, biz).map((x) => `<option value="${x.id ?? ''}" ${(w.site ?? null) === x.id ? 'selected' : ''}>${esc(x.name)} (${G.quarry.crewAt(biz, x.id)}/${G.quarry.siteCap(s, biz, x.id)})</option>`).join('')}</select>` : '';
    const mood = m >= 60 ? 'good' : m >= 40 ? '' : 'bad';
    return `<div class="crew"><div><b>${esc(w.name)}</b> <span class="tag">${esc(lv.name)}</span>${w.hurt ? ` <span class="tag bad">Hurt, ${w.hurt} day${w.hurt === 1 ? '' : 's'}</span>` : ''}
      <div class="muted">${lv.toNext != null ? `${Math.ceil(lv.toNext)} days to next rank` : 'Top rank'} · <span class="${mood}">${esc(G.quarry.moraleWord(m))} (${m})</span></div></div>
      <div class="btns"><button class="sm ${w.job === 'quarry' ? 'on' : ''}" data-act="qJob" data-w="${w.id}" data-j="quarry">Quarry</button><button class="sm ${w.job === 'dig' ? 'on' : ''}" data-act="qJob" data-w="${w.id}" data-j="dig" ${site && site.dig ? '' : 'disabled'}>Dig</button>
      <button class="sm" data-act="qTrain" data-w="${w.id}" ${lv.toNext == null ? 'disabled' : ''}>Train ${Qc.trainCost}</button><button class="sm" data-act="fire" data-w="${w.id}">Let go</button></div>${where ? `<div class="where">Works at ${where}</div>` : ''}</div>`;
  }).join('') || '<p class="muted">No crew. Hire someone.</p>';
  const pay = Object.entries(Qc.pay).map(([k, p]) => `<button class="sm ${biz.pay === k ? 'on' : ''}" data-act="qPay" data-p="${k}">${p.name} ${p.wage}</button>`).join('');
  const aleWait = Qc.aleEveryDays - (s.day - biz.lastAle);
  const cust = biz.lastReport.customers;
  if (part === 'overview') {
    const working = biz.crew.filter((w) => !w.hurt).length;
    return `<div class="row"><span>Crew <b>${biz.workers}</b> of ${G.workerSlots(biz)}${working < biz.workers ? ` <span class="warn">(${biz.workers - working} hurt)</span>` : ''}</span><button class="sm" data-act="sub" data-s="crew">Crew</button></div>
      <div class="row"><span>Digging the <b>${esc(Qc.layers[q.face].name.toLowerCase())}</b>${q.dig ? ' · shaft going down' : ''}</span><button class="sm" data-act="sub" data-s="pit">Pit</button></div>
      <p>Today's dig: ${fcText}${rest ? ' (rest day: nothing)' : ''}.</p>
      ${road ? `<p class="muted">On carts from your claims: ${road}.</p>` : ''}
      ${q.tools < Qc.tools.blunt ? '<p class="warn">Tools are blunt. Mend them on the Pit tab.</p>' : ''}${q.supports < 50 ? '<p class="warn">Shoring is weak. Shore up on the Pit tab.</p>' : ''}`;
  }
  const pitInfo = `<p class="muted">Pit ${biz.pit.w}×${biz.pit.h}: room for ${G.pitSlots(biz.pit)} miners${claimed.length ? ` (${G.workerSlots(biz)} with your claims)` : ''}. ${G.winchCount(biz)} winch${G.winchCount(biz) === 1 ? '' : 'es'} (+${Math.round(G.winchCount(biz) * Qc.winchBonus * 100)}%). Shop ${biz.interior.w}×${biz.interior.h}: about ${fmt(G.customersExpected(biz))} customers a day${cust ? `; yesterday ${cust.came} came and ${cust.served} bought` : ''}.</p>`;
  // Condition: season, tools, shoring and water.
  const sea = G.quarry.seasonOf(s);
  const S = G.quarry.season(s);
  const mend = G.quarry.mendQuote(q);
  const shore = G.quarry.shoreQuote(q);
  const risk = G.quarry.caveChance(q);
  const bar = (v, cls = '') => `<div class="bar ${cls}"><div style="width:${Math.max(0, Math.min(100, Math.round(v)))}%"></div></div>`;
  const toolPct = Math.round((1 - G.quarry.toolMult(q)) * 100);
  const waterPct = Math.round((1 - G.quarry.waterMult(q, q.layer)) * 100);
  const cond = `<h3>Pit condition</h3>
    <p><b>${esc(sea)}:</b> <span class="muted">${esc(S.note)}${S.output !== 1 ? ` Output ${S.output > 1 ? '+' : ''}${Math.round((S.output - 1) * 100)}%.` : ''}</span></p>
    <div class="row"><span>Tools <b>${Math.round(q.tools)}</b>${toolPct ? ` <span class="warn">(blunt: −${toolPct}% stone)</span>` : ''}</span>
      <button class="sm" data-act="qMend" ${mend.pts ? '' : 'disabled'}>Mend · ${mend.coin} + ${mend.plank} plank${mend.plank === 1 ? '' : 's'}</button></div>${bar(q.tools, q.tools < Qc.tools.blunt ? 'low' : '')}
    <div class="row"><span>Shoring <b>${Math.round(q.supports)}</b> <span class="${risk > 0.01 ? 'warn' : 'muted'}">cave-in risk ${risk >= 0.001 ? `${(risk * 100).toFixed(1)}% a day` : 'none'}</span></span>
      <button class="sm" data-act="qShore" ${shore.pts ? '' : 'disabled'}>Shore up · ${shore.log} log${shore.log === 1 ? '' : 's'}</button></div>${bar(q.supports, q.supports < 50 ? 'low' : '')}
    ${q.layer > 0 ? `<div class="row"><span>Floodwater <b>${Math.round(q.water)}</b>${waterPct ? ` <span class="warn">(−${waterPct}% in the ${esc(Qc.layers[q.layer].name.toLowerCase())})</span>` : ''}</span>
      <span class="muted">${G.quarry.pitCount(biz, 'pump', Qc.water.maxPumps)} pump${G.quarry.pitCount(biz, 'pump', Qc.water.maxPumps) === 1 ? '' : 's'}</span></div>${bar(q.water, 'water')}` : '<p class="muted">Water only gathers once you dig below the surface shelf.</p>'}
    <label class="chk"><input type="checkbox" data-act="qCare" ${biz.autoCare ? 'checked' : ''}> Mend tools and shore up automatically when they slip</label>
    ${help('Deeper layers need more shoring. Logs come from the lumber camp, plank handles from the woodshop. Pumps, sorting tables and stone sheds go in the pit (Enter building).')}`;
  if (part === 'pit') return `${pitInfo}${layers}${dig}${cond}<p>Today's dig here: ${stoneText(G.quarry.forecast(s, biz, null)) || 'nothing'}${rest ? ' (rest day: nothing)' : ''}.</p>`;
  return `${hireRow(app, biz)}${crew}
    <div class="row wrap"><span>Pay a day</span><span class="btns">${pay}</span></div>
    <label class="chk"><input type="checkbox" data-act="qRest" ${biz.restDay ? 'checked' : ''}> Give a rest day each week (no digging that day, happier crew)</label>
    <div class="row"><span>Ale for the crew lifts morale.</span>
      <button class="sm" data-act="qAle" ${aleWait > 0 ? 'disabled' : ''}>${aleWait > 0 ? `Ale in ${aleWait}d` : `Ale · ${biz.workers * Qc.aleCost}`}</button></div>
    ${help('Skill raises output and finds better stone. Low morale slows work, and unhappy miners quit or get poached. Send miners to your claims with the Works at list.')}`;
}

// The named crew of a mason yard: skill, morale, training, pay, rest and ale.
function crewHtml(app, biz) {
  const s = app.state;
  const Qc = G.QUARRY;
  const rows = biz.crew.map((w) => {
    const lv = G.quarry.levelInfo(w);
    const m = Math.round(w.morale);
    const mood = m >= 60 ? 'good' : m >= 40 ? '' : 'bad';
    return `<div class="crew"><div><b>${esc(w.name)}</b> <span class="tag">${esc(lv.name)}</span>
      <div class="muted">${lv.toNext != null ? `${Math.ceil(lv.toNext)} days to next level` : 'Top level'} · <span class="${mood}">${esc(G.quarry.moraleWord(m))} (${m})</span> · ${Math.round(lv.crack * 100)}% cracks · ${G.mason.wage(biz, w)} coin a day</div></div>
      <div class="btns"><button class="sm" data-act="qTrain" data-w="${w.id}" ${lv.toNext == null ? 'disabled' : ''}>Train ${Qc.trainCost}</button><button class="sm" data-act="fire" data-w="${w.id}">Let go</button></div></div>`;
  }).join('') || '<p class="muted">No masons. Hire someone.</p>';
  const pay = Object.entries(Qc.pay).map(([k, p]) => `<button class="sm ${biz.pay === k ? 'on' : ''}" data-act="qPay" data-p="${k}">${p.name} ${p.wage}</button>`).join('');
  const aleWait = Qc.aleEveryDays - (s.day - biz.lastAle);
  return `${hireRow(app, biz)}${rows}
    <div class="row wrap"><span>Pay a day</span><span class="btns">${pay}</span></div>
    <label class="chk"><input type="checkbox" data-act="qRest" ${biz.restDay ? 'checked' : ''}> Give a rest day each week (no cutting that day, happier crew)</label>
    <div class="row"><span>Ale for the crew lifts morale.</span>
      <button class="sm" data-act="qAle" ${aleWait > 0 ? 'disabled' : ''}>${aleWait > 0 ? `Ale in ${aleWait}d` : `Ale · ${biz.workers * Qc.aleCost}`}</button></div>
    ${help('Better masons ask for more: +1 coin a day for a journeyman, +2 skilled, +3 master. Unless you pay Good, skilled masons grumble, and unhappy skilled masons get poached by other yards.', 'Pay')}
    ${help('Masons get faster and crack fewer stones as they gain experience. Skilled hands rarely spoil a Good or Fine cut, and a master sometimes turns Good stone into a Fine block. Low morale slows work, and unhappy masons quit or get poached.')}`;
}

// The mason's daily plan, with the odds the best mason on the crew gets on each cut.
function masonRow(app, biz, r) {
    const pct = (x) => `${Math.round(x * 100)}%`;
    const rec = RECIPES[r];
    const o = G.mason.odds(biz, r);
    const odds = [`${pct(o.crack)} crack`];
    if (o.down) odds.push(`${pct(o.down)} a grade lower`);
    if (o.up) odds.push(`${pct(o.up)} Fine`);
    const v = G.mason.value(app.state, biz, r);
    const inG = Object.keys(rec.inputs)[0];
    const have = (biz.stock[inG] || 0) + (GOODS[inG].shopOnly ? Math.floor(app.state.market.goods[inG].stock) : 0);
    let short = GOODS[inG].shopOnly && !have ? ` <span class="warn">· no ${esc(goodName(inG))} for sale in town (order deliveries on the Tools tab)</span>` : '';
    if (rec.grade === 'Fine' && !G.mason.canFine(biz)) short += ' <span class="warn">· needs good tools (Tools tab)</span>';
    return `<tr><td>${esc(rec.product ? rec.grade : rec.name)} <span class="${v.profit > 0 ? 'good' : 'bad'}">${v.profit >= 0 ? '+' : ''}${fmt(Math.round(v.profit))} each</span>
      <div class="muted">${goodsList(rec.inputs)} (${fmt(v.cost)}) → about ${fmt(Math.round(v.value))} in sales · ${rec.labor} work · ${odds.join(', ')}${short}</div></td>
      <td class="num"><button class="sm" data-act="plan" data-r="${r}" data-d="-1">−</button> <b>${biz.plan[r] || 0}</b> <button class="sm" data-act="plan" data-r="${r}" data-d="1">+</button></td></tr>`;
}

// The daily plan's money: every cut and carving, less wages and royalty.
function planEstimate(app, biz) {
  const t = TRADES[biz.trade];
  let gross = 0;
  for (const r of t.recipes) gross += (biz.plan[r] || 0) * G.mason.value(app.state, biz, r).profit;
  const wages = G.quarry.dailyWage(biz);
  const roy = G.ranks.royalty(biz, app.state) / CONFIG.daysPerWeek;
  const net = Math.round(gross - wages - roy);
  return `<div class="estimate"><b>This plan, a day:</b> work +${fmt(Math.round(gross))}, wages −${fmt(wages)}, royalty −${fmt(Math.round(roy))} = <b class="${net >= 0 ? 'good' : 'bad'}">${net >= 0 ? '+' : ''}${fmt(net)}</b> <span class="muted">at today's prices</span></div>
    <p>Work <b>${G.planLabor(biz)}</b> of ${G.laborCapacity(biz)} a day${G.quarry.isRestDay(app.state, biz) ? ' (rest day today)' : ''}.</p>`;
}

// Carving: one group per product. A product needs its own station in the yard.
function masonCarving(app, biz) {
  const groups = Object.entries(G.PRODUCTS).map(([p, d]) => {
    const n = G.mason.stations(biz, p);
    const station = Object.values(INTERIOR_ITEMS).find((i) => i.carves === p);
    if (!n) return `<div class="row"><span><b>${esc(d.name)}</b> <span class="muted">· ${d.blocks} block${d.blocks === 1 ? '' : 's'} each · needs a ${esc(station.name.toLowerCase())} (${esc(goodsList(station.cost))}) in the yard</span></span></div>`;
    const rows = G.GRADES.map((g) => masonRow(app, biz, G.productId(p, g))).join('');
    return `<h3>${esc(d.name)} <span class="muted">${n} station${n === 1 ? '' : 's'}: up to ${n * G.MASON.perStation} a day</span></h3><table class="plan">${rows}</table>`;
  }).join('');
  return `${planEstimate(app, biz)}${groups}
    <p class="muted">Rough pieces sell at the market. Good and Fine pieces sell to customers at your shop, and to commissions.</p>
    ${help('Each carving uses blocks of its grade: Block (Good) makes a Good lintel. Place the matching station in the yard (Enter building) to carve a product; each station handles 2 a day. Fine work needs good tools. A cracked carving turns its blocks to rubble.')}`;
}

// Commissions: offers to answer and pieces to finish.
function masonJobs(app, biz) {
  const s = app.state;
  const list = (biz.commissions || []).filter((c) => c.status === 'offered' || c.status === 'active');
  const rows = list.map((c) => {
    const g = GOODS[c.good];
    const shop = c.qty * s.market.goods[c.good].price;
    const pct = shop ? Math.round(((c.pay - shop) / shop) * 100) : 0;
    const have = biz.stock[c.good] || 0;
    const canMake = G.mason.stations(biz, g.product) > 0 && (g.quality !== 'Fine' || G.mason.canFine(biz));
    const info = `<b>${esc(c.client)}</b>: ${c.qty} ${esc(g.short)} <span class="muted">for ${esc(c.note)}</span>
      <div>Pays <b>${c.pay}</b> <span class="${pct >= 0 ? 'good' : 'bad'}">(${pct >= 0 ? '+' : ''}${pct}% over the shop price)</span>${canMake ? '' : ' <span class="warn">· you cannot carve this yet</span>'}</div>`;
    if (c.status === 'offered') {
      return `<div class="order hl"><div>${info}<div class="muted">${c.days} days to finish once accepted. Answer within ${Math.max(0, G.MASON.commissions.offerDays - (s.day - c.offeredDay))} days.</div></div>
        <div class="btns"><button class="sm primary" data-act="cmAccept" data-id="${c.id}">Accept</button><button class="sm" data-act="cmDecline" data-id="${c.id}">Decline</button></div></div>`;
    }
    const left = c.due - s.day;
    return `<div class="order"><div>${info}<div class="${left <= 3 ? 'warn' : 'muted'}">Due in ${left} day${left === 1 ? '' : 's'} · ready ${Math.min(have, c.qty)} of ${c.qty}</div></div></div>`;
  }).join('') || '<p class="muted">No commissions right now. New ones come in every week or so.</p>';
  return `${rows}
    ${help(`Townsfolk order carved pieces of a set grade and pay about ${Math.round((G.MASON.commissions.payMult - 1) * 100)}% over the usual price. Pieces in storage are handed over automatically and are not sold to anyone else. Finishing on time raises your reputation, which brings richer clients; missing a deadline hurts it.`)}`;
}

function greatWorksCard(app, biz) {
  const s = app.state;
  const W = G.greatWorks;
  const D = W.data;
  const gw = s.greatWorks || { done: [], next: D.firstDay };
  const done = gw.done.map((d) => `<li><b>${esc(W.def(d.id).name)}</b> (day ${d.day}): ${esc(W.def(d.id).effect)}. You delivered ${d.share}%.</li>`).join('');
  const doneHtml = done ? `<p class="muted">Finished:</p><ul>${done}</ul>` : '';
  const helpHtml = help(`The town builds a wall, a bridge and a church tower, one at a time, each in stages. Masons of rank ${D.minRank} (${esc(G.RANKS.names.stoneworker[D.minRank - 1])}) and up can deliver stone goods to the current stage and are paid ${Math.round((D.payMult - 1) * 100)}% over the base price per piece. Masons from the region deliver too, so stages finish without you. When a work is done the town gains a lasting effect, and you get a share of its bonus by how much you delivered. Delivering at least ${Math.round(D.shareForCredit * 100)}% of a work counts toward rank 5.`);
  const st = W.stage(s);
  if (!st) {
    const left = Math.max(0, gw.next - s.day);
    const nextDef = D.works.find((w) => !gw.done.some((d) => d.id === w.id));
    const msg = nextDef ? `<p class="muted">No great work right now. The town plans the ${esc(nextDef.name.toLowerCase())} in about ${left} day${left === 1 ? '' : 's'}.</p>` : '<p class="muted">The town has finished every great work for now.</p>';
    return msg + doneHtml + helpHtml;
  }
  const rankOk = (biz.rank || 1) >= D.minRank;
  const rows = Object.entries(st.stage.needs).map(([g, need]) => {
    const got = need - st.left[g];
    const can = rankOk ? W.can(s, biz, g) : 0;
    const one = W.pay(g, 1);
    const btn = st.left[g] <= 0 ? '<span class="good">done</span>'
      : `<button class="sm ${can ? 'primary' : ''}" data-act="gwDeliver" data-g="${g}" data-q="${can}" ${can ? '' : 'disabled'}>Deliver ${can || ''}</button>`;
    return `<tr><td>${esc(GOODS[g].short)}</td><td>${got} / ${need}</td><td>${one} each</td><td>${btn}</td></tr>`;
  }).join('');
  const dueIn = st.dueDay - s.day;
  const share = st.cur.totalValue ? Math.round((st.cur.playerValue / st.cur.totalValue) * 100) : 0;
  return `<p><b>${esc(st.def.name)}</b>, stage ${st.cur.stage + 1} of ${st.def.stages.length}: ${esc(st.stage.name)}.
    <span class="muted">${dueIn >= 0 ? `Planned to finish in ${dueIn} days.` : 'Running late.'} When done: ${esc(st.def.effect.toLowerCase())}. Bonus pool ${st.def.bonus} coin.</span></p>
    ${rankOk ? '' : `<p class="warn">You need rank ${D.minRank} (${esc(G.RANKS.names.stoneworker[D.minRank - 1])}) to deliver.</p>`}
    <table class="plan"><tr><th>Needs</th><th>Delivered</th><th>Pays</th><th></th></tr>${rows}</table>
    <p class="muted">Your share of this work so far: ${share}%.</p>
    ${doneHtml}${helpHtml}`;
}

function masonPlan(app, biz) {
  const t = TRADES[biz.trade];
  const rows = t.recipes.filter((r) => !RECIPES[r].product).map((r) => masonRow(app, biz, r)).join('');
  const rep = biz.lastReport;
  const made = goodsList(rep.made);
  return `${planEstimate(app, biz)}
    <table class="plan">${rows}</table>
    <p><b>Yesterday:</b> ${made ? `made ${made}` : 'made nothing'}.</p>
    <p class="muted">Block (Rough) sells at the market. Block (Good) and Block (Fine) sell to customers at your shop. Rubble sells at the market.</p>
    ${help('Banker benches in the yard (Enter building) give masons a place to work. Saw pits speed up cutting; lifting frames mean fewer cracked stones.', 'The yard')}
    ${help('The stone sets the grade: Stone (Good) makes Block (Good), Stone (Fine) makes Block (Fine). Finer cuts take longer and crack more often. A cracked cut turns all its stone to rubble. The finest stone goes to your most skilled mason first.')}`;
}

// Tools: condition, mending and better sets. Fine blocks need good tools.
function masonTools(app, biz) {
  const T = G.MASON.tools;
  const tier = G.mason.tier(biz);
  const cond = Math.round(biz.tools.cond);
  const wear = G.mason.wear(biz);
  const mend = G.mason.mendQuote(biz);
  const bar = `<div class="bar ${cond < T.blunt ? 'low' : ''}"><div style="width:${Math.max(0, Math.min(100, cond))}%"></div></div>`;
  const sets = T.order.map((k) => {
    const t = T.tiers[k];
    const have = k === biz.tools.tier;
    const lower = T.order.indexOf(k) < T.order.indexOf(biz.tools.tier);
    const perks = [t.speed > 1 ? `+${Math.round((t.speed - 1) * 100)}% work` : '', t.crack < 1 ? `${Math.round((1 - t.crack) * 100)}% fewer cracks` : '', t.wear < 1 ? 'wear slower' : '', t.fine ? 'can cut Block (Fine)' : 'no Fine blocks'].filter(Boolean).join(', ');
    return `<div class="row"><span><b>${esc(t.name)}</b>${have ? ' <span class="tag">Yours</span>' : ''}<div class="muted">${esc(perks)}</div></span>
      ${have || lower ? '' : `<button class="sm" data-act="mTools" data-t="${k}" ${app.state.player.coin < t.cost ? 'disabled' : ''}>Buy · ${t.cost}</button>`}</div>`;
  }).join('');
  return `<div class="row"><span>${esc(tier.name)}: condition <b>${cond}</b>${wear.speed < 1 ? ` <span class="warn">(blunt: −${Math.round((1 - wear.speed) * 100)}% work, more cracks)</span>` : ''}</span>
      <button class="sm" data-act="mMend" ${mend.pts ? '' : 'disabled'}>Sharpen · ${mend.coin}</button></div>${bar}
    <h3>Tool sets</h3>${sets}
    ${help(`Every cut wears the tools a little. Below ${T.blunt} they are blunt: slower work and more cracked stone. Sharpening costs more for better sets. Block (Fine) can only be cut with good tools or better.`)}`;
}

// Standing orders for stone from an outside quarry: a weekly fee plus a fixed price per stone.
function masonSupply(app, biz) {
  const S = G.MASON.supply;
  const rows = S.goods.map((g) => {
    const cur = (biz.supply || {})[g] || 0;
    const price = G.mason.supplyPrice(g);
    const btns = [0, ...S.sizes].map((q) => `<button class="sm ${cur === q ? 'on' : ''}" data-act="mSupply" data-g="${g}" data-q="${q}">${q ? q : 'Off'}</button>`).join('');
    const week = cur ? ` · ${fmt(S.fee + cur * price)} coin a week` : '';
    return `<div class="row wrap"><span><b>${esc(goodName(g))}</b> <span class="muted">${price} each${week}</span></span><span class="btns">${btns}</span></div>`;
  }).join('');
  return `<p class="muted">An outside quarry brings stone every week, whatever the town has for sale.</p>${rows}
    ${help(`Each standing order costs ${S.fee} coin a week plus a fixed price per stone (a bit over the usual price). The first load comes as soon as you order; after that, a load arrives at the end of every week. If storage is full or coin runs short, only part of the load is taken.`)}`;
}

function stoneText(o) {
  return ['stone', 'goodstone', 'finestone'].filter((g) => Math.round(o[g]) > 0).map((g) => `${Math.round(o[g])} ${goodName(g)}`).join(', ');
}

// Layer buttons and the dig-deeper control for one dig site (siteId null = town pit).
function siteLayers(biz, q, siteId) {
  const Qc = G.QUARRY;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const sAttr = siteId ? ` data-s="${esc(siteId)}"` : '';
  const layers = Qc.layers.map((l, i) => {
    if (i > q.layer) return '';
    const left = Math.max(0, Math.round(q.left[i]));
    const mix = G.quarry.layerMix(q, i);
    return `<button class="layer ${i === q.face ? 'on' : ''}" data-act="qFace" data-i="${i}"${sAttr}><b>${i + 1}. ${esc(l.name)}</b>
      <span class="muted">${left ? `${left} stone left` : 'worked out'} · ${pct(mix[0])} rough, ${pct(mix[1])} good, ${pct(mix[2])} fine${l.yield < 1 ? ` · hauling ${pct(l.yield)}` : ''}</span></button>`;
  }).join('');
  let dig = '';
  const next = Qc.layers[q.layer + 1];
  if (q.dig) {
    const need = Qc.layers[q.dig.target].digWork;
    const diggers = biz.crew.filter((w) => w.job === 'dig' && (w.site ?? null) === siteId).length;
    dig = `<p>Sinking a shaft to the <b>${esc(Qc.layers[q.dig.target].name.toLowerCase())}</b>: ${Math.round(q.dig.done)} of ${need} work.</p>
      <div class="bar"><div style="width:${Math.min(100, Math.round((q.dig.done / need) * 100))}%"></div></div>
      <p class="${diggers ? 'muted' : 'warn'}">${diggers ? `${diggers} digging. Diggers don't quarry stone.` : 'Nobody is digging. Set someone to Dig in the crew list.'}</p>`;
  } else if (next) {
    const mix = G.quarry.layerMix(q, q.layer + 1);
    dig = `<div class="row"><span class="muted">Next: ${esc(next.name)} (${pct(mix[1])} good, ${pct(mix[2])} fine). ${next.digWork} days of digging.</span>
      <button class="sm" data-act="qDig"${sAttr}>Dig deeper · ${next.digCost}</button></div>`;
  } else dig = '<p class="muted">You have reached the bottom.</p>';
  return { layers, dig };
}

// Shoring and floodwater at a claim; the town pit shows these in its own section.
function siteCondition(biz, site, siteId) {
  const Qc = G.QUARRY;
  const bar = (v, cls = '') => `<div class="bar ${cls}"><div style="width:${Math.max(0, Math.min(100, Math.round(v)))}%"></div></div>`;
  const shore = G.quarry.shoreQuote(site);
  const risk = G.quarry.caveChance(site);
  const waterPct = Math.round((1 - G.quarry.waterMult(site, site.layer)) * 100);
  const pumps = G.quarry.pumpsAt(biz, siteId, site);
  const cost = Object.entries(G.INTERIOR_ITEMS.pump.cost).map(([g, n]) => `${n} ${goodName(g)}`).join(', ');
  return `<div class="row"><span>Shoring <b>${Math.round(site.supports)}</b> <span class="${risk > 0.01 ? 'warn' : 'muted'}">cave-in risk ${risk >= 0.001 ? `${(risk * 100).toFixed(1)}% a day` : 'none'}</span></span>
      <button class="sm" data-act="qShore" data-s="${esc(siteId)}" ${shore.pts ? '' : 'disabled'}>Shore up · ${shore.log} log${shore.log === 1 ? '' : 's'}</button></div>${bar(site.supports, site.supports < 50 ? 'low' : '')}
    ${site.layer > 0 ? `<div class="row"><span>Floodwater <b>${Math.round(site.water)}</b>${waterPct ? ` <span class="warn">(−${waterPct}%)</span>` : ''} · ${pumps} pump${pumps === 1 ? '' : 's'}</span>
      <button class="sm" data-act="cPump" data-c="${esc(siteId)}" ${pumps >= Qc.water.maxPumps ? 'disabled' : ''}>Add pump · ${cost}</button></div>${bar(site.water, 'water')}` : '<p class="muted">Water only gathers once you dig below the surface shelf.</p>'}`;
}

function claimOwnerText(s, c) {
  if (c.owner == null) return 'For sale';
  if (G.playerBusinesses(s).some((b) => b.id === c.owner)) return 'Yours';
  return `Owned by ${esc(c.ownerName)}`;
}

// One claim: what it holds, who owns it, and what you can do with it.
function claimBody(app, c, full) {
  const s = app.state;
  const biz = G.playerBusinesses(s).find((b) => b.quarry);
  const C = G.CLAIMS;
  const mine = biz && c.owner === biz.id;
  const best = Math.round((c.bonus || 0) * 100);
  let html = `<p class="muted">${c.travel} day${c.travel === 1 ? '' : 's'} by cart · ${G.claims.stoneLeft(c)} stone in the ground${best ? ` · richer rock: ${best}% of rough stone comes up better` : ''}.</p>`;
  if (mine) {
    const { layers, dig } = siteLayers(biz, c, c.id);
    const n = G.quarry.crewAt(biz, c.id);
    const cap = G.quarry.siteCap(s, biz, c.id);
    const fc = stoneText(G.quarry.forecast(s, biz, c.id));
    html += `<div class="row"><span>${c.pits} pit${c.pits === 1 ? '' : 's'} · miners <b>${n}</b> of ${cap}</span>
      ${c.pits >= C.maxPits ? '<span class="muted">No room for more pits</span>' : `<button class="sm" data-act="cPit" data-c="${esc(c.id)}">Open a pit · ${G.claims.pitCost(c)}</button>`}</div>
      ${n ? `<p class="muted">Today: ${fc || 'nothing'}, arriving in ${c.travel} day${c.travel === 1 ? '' : 's'} (carting ${C.haulPerDay * c.travel} coin a load).</p>` : '<p class="warn">Nobody works here. Send miners from the crew list (Business tab).</p>'}
      ${full ? `${layers}${dig}${siteCondition(biz, c, c.id)}` : ''}`;
  } else if (c.owner == null) {
    html += biz && !G.claims.canBuy(s, biz) ? `<p class="muted">A second claim needs rank ${G.RANKS.claimRank} (${esc(G.ranks.name(biz, G.RANKS.claimRank))}). Price ${c.price}.</p>`
      : biz ? `<div class="row"><span class="muted">Comes with 1 pit for ${C.minersPerPit} miners. More pits cost more each time. A second claim needs rank ${G.RANKS.claimRank}.</span><button class="sm" data-act="cBuy" data-c="${esc(c.id)}">Buy · ${c.price}</button></div>`
      : '<p class="muted">Only a quarry can buy and work a claim.</p>';
  } else html += `<p class="muted">${c.pits} pit${c.pits === 1 ? '' : 's'} working.</p>`;
  return html;
}

function claimCard(app, id) {
  const c = G.claims.get(app.state, id);
  if (!c) return '';
  return `<section class="card"><button class="close" data-act="deselect" aria-label="Close">×</button><h2>${esc(c.name)} <span class="tag">${claimOwnerText(app.state, c)}</span></h2>${claimBody(app, c, true)}</section>`;
}

function claimsCard(app) {
  const s = app.state;
  if (!s.claims || !s.claims.length) return '';
  const biz = G.playerBusinesses(s).find((b) => b.quarry);
  const rows = s.claims.map((c) => {
    const mine = biz && c.owner === biz.id;
    return `<div class="claim ${mine ? 'mine' : ''}"><div class="row"><b>${esc(c.name)}</b><span class="tag ${c.owner == null ? '' : mine ? 'good' : 'bad'}">${claimOwnerText(s, c)}</span></div>${claimBody(app, c, mine)}</div>`;
  }).join('');
  return `<section class="card" id="claims"><h2>Claims outside town</h2>
    ${help('Rock outcrops on the edge of the map. Buy one to dig more stone than the town pit holds. Farther claims have richer rock but the carts take longer. Claims need shoring and flood when you dig deep, just like the town pit. Other quarries buy them too.')}${rows}</section>`;
}

function offersWaiting(s) {
  return G.playerBusinesses(s).some((b) => b.quarry) ? (s.contracts || []).filter((c) => c.status === 'offer').length : 0;
}

function contractsCard(app) {
  const s = app.state;
  const biz = G.playerBusinesses(s).find((b) => b.quarry);
  if (!biz) return '';
  const rep = s.player.reputation;
  const tier = G.quarry.repTier(rep);
  const offers = s.contracts.filter((c) => c.status === 'offer');
  const active = s.contracts.filter((c) => c.status === 'active');
  const recent = s.contracts.filter((c) => c.status === 'done' || c.status === 'failed').slice(-3).reverse();
  const kindTag = (c) => G.quarry.isContract(c) ? '<span class="tag">Contract</span>' : '<span class="tag">Buy order</span>';
  // Pay per stone against selling it yourself: the market's sell price, or the full shop price
  // for grades only shops sell. Green when the job pays more.
  const vsSell = (c) => {
    const per = G.quarry.isContract(c) ? c.payWeek / c.perWeek : c.pay / c.qty;
    const own = GOODS[c.good].shopOnly ? s.market.goods[c.good].price : G.sellPrice(s, c.good, biz);
    if (!own) return '';
    const pct = Math.round((per / own - 1) * 100);
    return ` <span class="${pct >= 0 ? 'good' : 'bad'}"><b>${pct >= 0 ? '+' : ''}${pct}%</b> vs selling (${fmt(per)} a stone, not ${own})</span>`;
  };
  const offerRow = (c) => {
    const g = goodName(c.good);
    const left = G.QUARRY.offerDays - (s.day - c.posted);
    const what = G.quarry.isContract(c)
      ? `${c.perWeek} ${esc(g)} every week · ${c.payWeek} coin a week${vsSell(c)}<div class="muted">For ${esc(c.note)}. Runs ${c.seasons} seasons (${c.weeks} weeks, ${c.pay} coin in all). Short weeks cost reputation.`
      : `${c.qty} ${esc(g)} · pays ${c.pay}${vsSell(c)}<div class="muted">For ${esc(c.note)}. ${c.days} days to deliver once taken.`;
    return `<div class="order new"><div>${kindTag(c)} <b>${esc(c.client)}</b> · ${what} Offer ends in ${left} day${left === 1 ? '' : 's'}.</div></div>
      <span class="btns"><button class="sm primary" data-act="cAccept" data-id="${c.id}">Take</button><button class="sm" data-act="cDecline" data-id="${c.id}">No</button></span></div>`;
  };
  const activeRow = (c) => {
    const g = goodName(c.good);
    const have = biz.stock[c.good] || 0;
    const need = G.quarry.jobNeed(c);
    let body;
    if (G.quarry.isContract(c)) {
      const days = c.nextCheck - s.day + 1;
      body = `${c.weekDelivered} of ${c.perWeek} ${esc(g)} this week · week ${c.week + 1} of ${c.weeks}
        <div class="${need && days <= 2 ? 'warn' : 'muted'}">${need ? `${need} more due in ${days} day${days === 1 ? '' : 's'}` : 'This week is covered'}. ${c.missed ? `${c.missed} short week${c.missed === 1 ? '' : 's'} so far. ` : ''}Pays ${c.payWeek} a week.</div>`;
    } else {
      const days = c.due - s.day;
      body = `${c.delivered} of ${c.qty} ${esc(g)} · pays ${c.pay}
        <div class="${days <= 2 ? 'warn' : 'muted'}">Due in ${days} day${days === 1 ? '' : 's'}.</div>`;
    }
    return `<div class="order hl"><div>${kindTag(c)} <b>${esc(c.client)}</b> · ${body}<div class="muted">You have ${have} in stock. It is handed over each evening and kept back from sale.</div></div>
      <button class="sm" data-act="cDeliver" data-id="${c.id}" ${have && need ? '' : 'disabled'}>Deliver now</button></div>`;
  };
  return `<section class="card" id="jobs"><h2>Stone jobs ${offers.length ? `<span class="badge">${offers.length} new</span>` : ''}</h2>
    <p>Reputation <b>${rep}</b> · ${esc(tier.name)} · ${active.length} of ${G.QUARRY.maxActive} jobs running</p>
    <div class="bar"><div style="width:${rep}%"></div></div>
    ${help(`<b>Buy orders</b> want one lump of stone by a deadline. <b>Contracts</b> want a set amount every week for 2 or 4 seasons and pay weekly. Better reputation brings bigger, better-paying jobs and new clients (the sculptor at 30, the lord's steward at 45).`)}
    ${offers.length ? `<h3>Offers</h3>${offers.map(offerRow).join('')}` : '<p class="muted">No offers right now. New ones arrive every few days.</p>'}
    ${active.length ? `<h3>Running</h3>${active.map(activeRow).join('')}` : ''}
    ${recent.length ? `<p class="muted">${recent.map((c) => `${c.status === 'done' ? 'Done' : 'Failed'}: ${esc(c.client)}`).join(' · ')}</p>` : ''}
  </section>`;
}

function builderWork(app, biz) {
  const s = app.state;
  const projects = G.builderProjects(s, biz);
  if (!projects.length) return '<p>No projects. Take an order from the notice board below.</p>';
  return `<h3>Projects</h3>${projects.map((o) => {
    const bt = G.orderSpec(o);
    let status;
    if (o.status === 'building') status = `building, ${Math.round((o.laborDone / o.laborNeeded) * 100)}% done`;
    else {
      const need = {};
      for (const [g, q] of Object.entries(bt.materials)) if ((biz.stock[g] || 0) < q) need[g] = q - (biz.stock[g] || 0);
      status = Object.keys(need).length ? `needs ${goodsList(need)}` : 'materials ready, starts today';
    }
    return `<div class="proj"><b>${esc(bt.name)}</b> for ${o.client === 'player' ? 'you' : 'the town'} · pays ${o.payment}<div class="muted">${esc(status)}</div></div>`;
  }).join('')}<p class="muted">Each worker adds 1 day of work; a ${BUILDING_TYPES.cottage.name.toLowerCase()} takes ${BUILDING_TYPES.cottage.buildDays * CONFIG.crewSize} worker-days.</p>`;
}

function marketCard(app) {
  const s = app.state;
  const mine = G.playerBusinesses(s);
  const biz = mine.find((b) => b.id === app.focusId) || mine[0];
  // One row per resource; resources with grades get a quality dropdown.
  const groups = [];
  for (const g of GOOD_ORDER) {
    const r = GOODS[g].resource || g;
    const grp = groups.find((x) => x.r === r);
    if (grp) grp.goods.push(g);
    else groups.push({ r, goods: [g] });
  }
  const rows = groups.map(({ r, goods }) => {
    const pick = app.mktQuality && goods.includes(app.mktQuality[r]) ? app.mktQuality[r] : goods[0];
    const g = pick;
    const m = s.market.goods[g];
    const label = goods.length > 1
      ? `${esc(GOODS[g].resource)} <select class="qual" data-act="mktQ" data-r="${esc(r)}">${goods.map((x) => `<option value="${x}" ${x === g ? 'selected' : ''}>${esc(GOODS[x].quality)}</option>`).join('')}</select>`
      : esc(GOODS[g].short);
    const diff = m.price - m.prevPrice;
    const arrow = diff > 0.05 ? '<span class="up">▲</span>' : diff < -0.05 ? '<span class="down">▼</span>' : '<span class="muted">·</span>';
    const have = biz ? biz.stock[g] || 0 : 0;
    if (GOODS[g].shopOnly) {
      // Not traded here: customers buy it at a quarry's shop. Others can still buy from the quarry.
      const ownShop = biz && TRADES[biz.trade].outputs.includes(g);
      return `<tr><td>${label}</td><td class="num">${fmt(m.price)} ${arrow}</td><td class="num">${Math.floor(m.stock)}</td><td class="num">${have}</td>
        <td class="btns">${ownShop ? '<span class="muted">sold in your shop</span>' : `<button class="sm" data-act="buy" data-g="${g}" data-q="1">+1</button><button class="sm" data-act="buy" data-g="${g}" data-q="10">+10</button> <span class="muted">from ${GOODS[g].resource === 'Block' ? 'a mason' : 'the quarry'}</span>`}</td></tr>`;
    }
    return `<tr><td>${label}</td><td class="num">${fmt(m.price)} ${arrow}</td><td class="num">${Math.floor(m.stock)}</td><td class="num">${have}</td>
      <td class="btns"><button class="sm" data-act="buy" data-g="${g}" data-q="1">+1</button><button class="sm" data-act="buy" data-g="${g}" data-q="10">+10</button>
      <button class="sm" data-act="sell" data-g="${g}" data-q="1" ${have ? '' : 'disabled'}>−1</button><button class="sm" data-act="sell" data-g="${g}" data-q="${have}" ${have ? '' : 'disabled'}>Sell all</button></td></tr>`;
  }).join('');
  return `<section class="card"><h2>Market</h2>
    <table class="mkt"><tr><th>Good</th><th class="num">Price</th><th class="num">Market</th><th class="num">You</th><th></th></tr>${rows}</table>
    ${help(`The market trades only the lowest grade of a material. Stone (Good) and (Fine) are sold by quarries to customers in their shops, at the price shown; the Market column for them is what the shops hold. You buy at the price shown and sell for ${Math.round(CONFIG.marketSpread * 100)}% of it (always at least 1 coin less)${biz && G.shopLayout(biz.interior).appeal ? `, plus ${Math.min(G.shopLayout(biz.interior).appeal, CONFIG.maxAppealBonus)}% from your shop's layout appeal` : ''}.`)}</section>`;
}

function noticeCard(app) {
  const s = app.state;
  const mine = G.playerBusinesses(s);
  const builder = mine.find((b) => TRADES[b.trade].kind === 'build');
  const list = G.activeOrders(s);
  if (!list.length) return '<section class="card"><h2>Notice board</h2><p class="muted">No building orders right now.</p></section>';
  return `<section class="card"><h2>Notice board</h2>${list.map((o) => {
    const bt = G.orderSpec(o);
    let status;
    if (o.status === 'open') {
      const left = CONFIG.orderExpiryDays - (s.day - o.posted);
      status = o.client === 'town' ? `open, withdrawn in ${left} day${left === 1 ? '' : 's'}` : 'open';
    } else {
      const who = G.getBusiness(s, o.builderId);
      status = `${o.status === 'building' ? 'being built' : 'taken'} by ${who && who.owner === 'player' ? 'you' : esc(who ? who.name : 'a builder')}`;
    }
    const take = builder && o.status === 'open'
      ? `<button class="sm" data-act="takeOrder" data-id="${o.id}">Take order</button>` : '';
    return `<div class="order"><div><b>${esc(bt.name)}</b> · pays ${o.payment} (half up front)<div class="muted">${esc(o.note)}. Needs ${goodsList(bt.materials)}. ${status}.</div></div>${take}</div>`;
  }).join('')}</section>`;
}

function boardCard(app) {
  const notes = app.state.market.notes.slice(0, 8);
  return `<section class="card"><h2>Market board</h2>${notes.length ? `<ul class="notes">${notes.map((n) => `<li class="${n.pct > 0 ? 'up' : 'down'}"><span class="muted">Day ${n.day}</span> ${esc(n.text)}</li>`).join('')}</ul>` : '<p class="muted">Prices are steady.</p>'}</section>`;
}

// Where the money comes from and goes: yesterday, and the last 7 days (wages and the royalty fall weekly).
function ledgerCard(app) {
  const mine = G.playerBusinesses(app.state);
  const rows = new Map();
  const add = (b, l, col) => {
    const who = mine.length > 1 ? TRADES[b.trade].site : '';
    const key = `${l.label}|${who}`;
    if (!rows.has(key)) rows.set(key, { label: l.label, who, day: 0, week: 0 });
    rows.get(key)[col] += l.amount;
  };
  for (const b of mine) {
    for (const l of b.ledger.last) add(b, l, 'day');
    for (const d of b.ledger.days || [b.ledger.last]) for (const l of d) add(b, l, 'week');
  }
  const list = [...rows.values()].sort((a, b) => b.week - a.week);
  if (!list.length) return '<section class="card"><h2>Money</h2><p class="muted">No money has moved yet. End a day to see what you earn and spend.</p></section>';
  const n = (v) => `<td class="num ${v < 0 ? 'bad' : v > 0 ? 'good' : 'muted'}">${v > 0 ? '+' : ''}${v ? fmt(v) : '·'}</td>`;
  const day = list.reduce((a, l) => a + l.day, 0);
  const week = list.reduce((a, l) => a + l.week, 0);
  const days = Math.max(1, ...mine.map((b) => (b.ledger.days || [b.ledger.last]).length));
  return `<section class="card"><h2>Money</h2><table class="ledger">
    <tr class="muted"><td></td><td class="num">Yesterday</td><td class="num">Last ${days} day${days === 1 ? '' : 's'}</td></tr>
    ${list.map((l) => `<tr><td>${esc(l.label)}${l.who ? ` <span class="muted">${esc(l.who)}</span>` : ''}</td>${n(l.day)}${n(l.week)}</tr>`).join('')}
    <tr class="total"><td>Profit</td>${n(day)}${n(week)}</tr></table>
    ${help('Wages and the lord\'s royalty are paid at the end of each week, so the last-7-days column shows your real profit better than yesterday.')}</section>`;
}

function townCard(app) {
  const s = app.state;
  const own = G.ownershipStatus(s);
  const built = s.buildings.filter((b) => b.status === 'built' && b.type !== 'market').length;
  let unlock;
  if (own.need == null) unlock = '<p class="muted">You own as many buildings as this prototype allows.</p>';
  else if (!own.unlocked) {
    const pct = Math.max(0, Math.min(100, Math.round((own.worth / own.need) * 100)));
    unlock = `<p>Own building no. ${own.count + 1} at <b>${own.need}</b> net worth.</p><div class="bar"><div style="width:${pct}%"></div></div>`;
  } else {
    unlock = `<p class="good">You can own another building. Order a workshop for a new trade; the builder charges about ${commissionCost()} coin, half when work starts.</p>
      <div class="row"><select id="commissionTrade">${G.TRADE_ORDER.map((t) => `<option value="${t}" ${G.sameTradeBlock(s, t) ? 'disabled' : ''}>${esc(TRADES[t].site)}${G.sameTradeBlock(s, t) ? ` (needs rank ${G.RANKS.claimRank})` : ''}</option>`).join('')}</select>
      <button data-act="commission">Pick a plot</button></div>`;
  }
  return `<section class="card"><h2>Town</h2>
    <p>${s.town.population} people, homes for ${G.housing(s)}. ${built} buildings. ${G.laborPool(s)} looking for work.</p>
    ${unlock}</section>`;
}

function commissionCost() {
  return G.orderPayment('workshop');
}

function logCard(app) {
  return `<section class="card"><h2>Town news</h2><ul class="log">${app.state.log.slice(0, 12).map((l) => `<li class="${l.kind}"><span class="muted">Day ${l.day}</span> ${esc(l.text)}</li>`).join('')}</ul></section>`;
}

// The game menu: opened from the Menu button in the top bar.
export function gameMenuHtml() {
  return `<div class="row"><h1>Menu</h1><button class="close" data-act="menuClose" aria-label="Close">×</button></div>
    <p class="muted">The game saves in this browser at the end of every day and when you go to the main menu.</p>
    <button class="primary" data-act="menuClose">Back to the game</button>
    <div class="row wrap"><button data-act="newGame">Main menu</button>${globalThis.NO_DOWNLOADS ? '' : '<button data-act="exportSave">Download save</button>'}<button data-act="importSave">Load save file</button></div>
    <div class="row wrap"><button data-dev="openReport">Report a bug or idea</button><button data-dev="openDev">Dev tools</button></div>`;
}

function expandCard(app, biz) {
  const s = app.state;
  const tool = app.tool || {};
  const parts = [['floor', biz.pit ? 'Shop' : 'Floor', biz.interior]];
  if (biz.pit) parts.push(['pit', biz.quarry ? 'Pit' : 'Yard', biz.pit]);
  const shop = G.hasShop(biz);
  const effect = (part, spec, grid, side) => {
    if (part === 'pit' && !biz.quarry) return `${spec.tiles} more tiles for benches and yard gear`;
    if (part === 'pit') {
      const w = grid.w + (side === 'x' ? 1 : 0);
      const h = grid.h + (side === 'y' ? 1 : 0);
      const more = Math.floor((w * h) / G.QUARRY.pitTilesPerMiner) - G.workerSlots(biz);
      return more > 0 ? `room for ${more} more miner${more === 1 ? '' : 's'}` : 'no new miner yet (needs more tiles)';
    }
    if (shop) return `about ${fmt((G.customersExpected(biz) / (grid.w * grid.h)) * spec.tiles)} more customers a day`;
    return `${spec.tiles} more tiles for furniture`;
  };
  const rows = parts.map(([part, label, grid]) => {
    const pending = G.pendingExpansion(s, biz.id, part);
    if (pending) {
      const who = pending.builderId ? G.getBusiness(s, pending.builderId) : null;
      const st = pending.status === 'open' ? 'waiting for a builder to take it'
        : pending.status === 'building' ? `being built, ${Math.round((pending.laborDone / pending.laborNeeded) * 100)}% done`
          : `taken by ${who && who.owner === 'player' ? 'you' : esc(who ? who.name : 'a builder')}, gathering materials`;
      return `<div class="order hl"><div><b>${label} ${grid.w}×${grid.h}</b><div class="muted">${esc(pending.expand.name)} on order: ${st}.</div></div></div>`;
    }
    const btn = (side) => {
      const on = app.expandPick && app.expandPick.part === part && app.expandPick.side === side;
      const w = grid.w + (side === 'x' ? 1 : 0);
      const h = grid.h + (side === 'y' ? 1 : 0);
      return `<button class="sm ${on ? 'on' : ''}" data-act="expandPick" data-p="${part}" data-s="${side}">${side === 'x' ? 'Add column' : 'Add row'} (${w}×${h})</button>`;
    };
    return `<div class="row wrap"><span><b>${label}</b> ${grid.w}×${grid.h}</span><span class="btns">${btn('x')}${btn('y')}</span></div>`;
  }).join('');
  let pick = '';
  if (app.expandPick) {
    const { part, side } = app.expandPick;
    const grid = part === 'pit' ? biz.pit : biz.interior;
    const q = G.expansionQuote(s, biz.id, part, side);
    if (q.spec) {
      pick = `<div class="order"><div><b>${esc(q.spec.name)}</b>: a ${side === 'x' ? 'column' : 'row'} of ${q.spec.tiles} tiles, ${effect(part, q.spec, grid, side)}.
        <div class="muted">A builder charges ${q.spec.payment} coin (half when work starts) and needs ${goodsList(q.spec.materials)}. About ${q.spec.buildDays} day${q.spec.buildDays === 1 ? '' : 's'} of building once started.</div>
        ${q.ok ? '' : `<div class="warn">${esc(q.reason)}</div>`}</div>
        <button class="sm primary" data-act="expandOrder" ${q.ok ? '' : 'disabled'}>Order it</button></div>`;
    }
  }
  return `<section class="card"><h2>Make it bigger</h2>
    ${help(`${biz.pit && !biz.quarry ? 'A bigger yard fits more banker benches and gear. A bigger shop brings more customers.' : biz.pit ? 'A bigger pit fits more miners (one for every ' + G.QUARRY.pitTilesPerMiner + ' tiles). A bigger building brings more customers.' : shop ? 'A bigger shop brings more customers.' : 'More floor means more room for stations and storage.'} Each extension is an order for the town's builders.`)}
    ${tool.expand ? '' : `<button data-act="toolExpand">Edit mode: show where it can grow</button>`}
    ${rows}${pick}</section>`;
}

// What the layout is doing, with tips on what to fix.
// The mason's yard: what each bench has next to it.
function yardCard(app, biz) {
  const Y = G.mason.yard(biz);
  if (!Y.length) return '<h3>Yard layout</h3><p class="warn">No banker benches: your masons have nowhere to work. Place one in the yard.</p>';
  const rows = Y.map((b, i) => `<li class="${b.stack && b.frame ? 'good' : 'warn'}">${esc(G.MASON.benchTiers[b.tier].name)} ${i + 1}: ${b.stack ? '✓ stone stack next to it' : '○ no stone stack next to it'}, ${b.frame ? '✓ lifting frame' : '○ no lifting frame'}</li>`).join('');
  return `<h3>Yard layout</h3><ul class="tips">${rows}</ul>
    ${help(`What stands right next to a bench (diagonals count) helps the two masons working there. A stone stack next to it saves carrying: +${Math.round(G.MASON.stackBonus * 100)}% work. A lifting frame next to it lowers stones gently: ${Math.round((1 - G.MASON.frameCrack) * 100)}% fewer cracks. One stack or frame can serve several benches. Your best masons take the best benches.`)}`;
}

function layoutCard(app, biz, L) {
  const own = biz.owner === 'player';
  const tips = [];
  if (L.doorBlocked) tips.push(['bad', 'The door is blocked, so nobody can get in. Move the door or clear the spot.']);
  if (!L.counter) tips.push(['bad', `No counter customers can reach. Most turn round (×${G.LAYOUT.noCounterMult} customers).`]);
  if (L.crowd < 1) tips.push(['warn', `Crowded: only ${Math.round(L.free * 100)}% of the floor is open to walk on. Customers want ${Math.round(G.LAYOUT.freeTarget * 100)}%.`]);
  const zero = Object.entries(L.items).filter(([, v]) => v.value === 0);
  const unreach = zero.filter(([, v]) => v.why.startsWith('customers cannot')).length;
  const backSigns = zero.filter(([, v]) => v.why.startsWith('signs only')).length;
  const farShelves = Object.values(L.items).filter((v) => v.why.startsWith('too far')).length;
  if (unreach) tips.push(['warn', `${unreach} item${unreach === 1 ? '' : 's'} customers cannot reach (walled in by other furniture).`]);
  if (backSigns) tips.push(['warn', `${backSigns} sign${backSigns === 1 ? ' is' : 's are'} not on the door wall, so nobody outside sees ${backSigns === 1 ? 'it' : 'them'}.`]);
  if (farShelves) tips.push(['warn', `${farShelves} display shel${farShelves === 1 ? 'f is' : 'ves are'} more than ${G.LAYOUT.nearCounter} tiles from a counter and sell${farShelves === 1 ? 's' : ''} poorly.`]);
  if (!tips.length) tips.push(['good', 'Good layout. Shelves near a counter and open floor bring the most customers.']);
  return `<h3>Shop layout ${G.hasShop(biz) ? `<span class="muted">customers ×${(L.mult).toFixed(2)}</span>` : ''}</h3>
    <ul class="tips">${tips.map(([k, t]) => `<li class="${k}">${esc(t)}</li>`).join('')}</ul>
    ${help(`Customers come in at the door (yellow arrow) and walk on open floor. A counter is where they pay; display shelves within ${G.LAYOUT.nearCounter} tiles of one sell much better. Signs only work along the door wall (the far left). Keep about ${Math.round(G.LAYOUT.freeTarget * 100)}% of the floor open.`)}
    <div class="row wrap"><button class="sm ${app.layoutView ? 'on' : ''}" data-act="layoutView">${app.layoutView ? 'Hide' : 'Show'} layout</button>${own ? `<button class="sm ${app.tool && app.tool.door ? 'on' : ''}" data-act="toolDoor">Move door</button>` : ''}</div>`;
}

function benchUpgrade(app, biz, item) {
  const q = G.mason.benchQuote(app.state, biz, item.id);
  if (!q.next) return `<p class="muted">${esc(G.MASON.benchTiers[item.tier || 0].name)}: the best bench there is.</p>`;
  const n = q.next;
  const mats = Object.entries(n.cost).filter(([g]) => g !== 'coin').map(([g, v]) => `${v} ${goodName(g)}`).join(', ');
  return `<div class="row"><span>Upgrade to <b>${esc(n.name)}</b>: +${Math.round(n.speed * 100)}% work and fewer cracks for the two masons here.<div class="muted">${n.cost.coin} coin + ${esc(mats)}</div></span>
    <button class="sm" data-act="mBench" data-id="${item.id}" ${q.ok && q.coin <= app.state.player.coin ? '' : 'disabled'}>Upgrade · ${q.coin || ''}</button></div>`;
}

function interiorPanel(app) {
  const s = app.state;
  const biz = G.getBusiness(s, app.interiorBizId);
  if (!biz) return '';
  const st = G.interiorStats(biz);
  const L = G.shopLayout(biz.interior);
  const own = biz.owner === 'player';
  const t = TRADES[biz.trade];
  const tool = app.tool || {};
  let palette = '';
  if (own) {
    const order = biz.quarry && biz.pit ? [...G.QUARRY_FLOOR_ORDER, ...G.PIT_ORDER] : biz.pit ? [...G.MASON_FLOOR_ORDER, ...G.YARD_ORDER] : G.INTERIOR_ORDER;
    const dd = G.dateInfo(s);
    const due = biz.wagesOwed + G.quarry.dailyWage(biz) * dd.daysToWages;
    const short = s.player.coin - due;
    palette = `<section class="card"><h2>Furnish</h2>
      <p class="${short < 50 ? 'warn' : 'muted'}">You have ${fmt(s.player.coin)} coin and owe ${fmt(due)} in wages in ${dd.daysToWages} day${dd.daysToWages === 1 ? '' : 's'}.${short < 50 ? ' Careful: buying more could leave you unable to pay.' : ''}</p>
      ${help(`${TOUCH ? 'Pick an item, tap the floor to preview it, then tap the same spot again to place it.' : 'Pick an item, then click the floor. Press R to rotate.'} Materials come from your stock first; the rest is bought at market price.`)}
      <div class="palette">${order.map((type) => {
        const d = INTERIOR_ITEMS[type];
        const q = G.interiorItemQuote(s, biz.id, type);
        const name = type === 'station' ? t.stationName : d.name;
        return `<button class="item ${tool.type === type && !tool.moveId ? 'on' : ''}" data-act="tool" data-t="${type}">
          <b>${esc(name)}</b><span>${esc(d.info)}${d.pit ? ' · goes in the pit' : d.yard ? ' · goes in the yard' : ''}</span><span class="muted">${goodsList(d.cost)}</span><span class="${q.coin > s.player.coin ? 'bad' : q.coin ? 'warn' : 'good'}">${q.coin ? `costs ${fmt(q.coin)} coin (you have ${fmt(s.player.coin)})` : 'free: all in your stock'}</span></button>`;
      }).join('')}</div>
      <div class="row wrap"><button class="${tool.move ? 'on' : ''}" data-act="toolMove">Move</button><button class="${tool.remove ? 'on' : ''}" data-act="toolRemove">Remove</button>
      <button data-act="rotate">${TOUCH ? 'Rotate' : 'Rotate (R)'}</button><button data-act="toolNone">Done</button></div>
      <p class="muted">Removing an item puts its materials back in your stock.</p></section>`;
  }
  const found = app.selectedItemId && [biz.interior, biz.pit].filter(Boolean).flatMap((g) => g.items).find((i) => i.id === app.selectedItemId);
  const sel = found;
  const rows = biz.pit && !biz.quarry
    ? `<tr><td>Masons (banker benches in the yard ${biz.pit.w}×${biz.pit.h})</td><td class="num">${biz.workers} of ${G.workerSlots(biz)}</td></tr>
      <tr><td>Saw pits (+${Math.round(G.MASON.sawpitBonus * 100)}% work each) · lifting frames</td><td class="num">${G.quarry.pitCount(biz, 'sawpit', G.MASON.maxSawpits)} · ${G.quarry.pitCount(biz, 'frame', G.MASON.maxFrames)}</td></tr>`
    : biz.pit
    ? `<tr><td>Miners (pit ${biz.pit.w}×${biz.pit.h})</td><td class="num">${biz.workers} of ${G.workerSlots(biz)}</td></tr>
      <tr><td>Winches (+${Math.round(G.QUARRY.winchBonus * 100)}% each)</td><td class="num">${G.winchCount(biz)}</td></tr>`
    : `<tr><td>Worker places (stations)</td><td class="num">${biz.workers} of ${st.slots}</td></tr>`;
  const cust = G.hasShop(biz) ? `<tr><td>Customers a day (shop ${biz.interior.w}×${biz.interior.h})</td><td class="num">about ${fmt(G.customersExpected(biz))}</td></tr>` : '';
  const editing = tool.expand
    ? `<p class="good">Edit mode: ${TOUCH ? 'tap' : 'click'} a blue strip on the ${biz.pit ? `shop or ${biz.quarry ? 'pit' : 'yard'}` : 'floor'} edge, or pick below. <button class="sm" data-act="toolNone">Done</button></p>`
    : '';
  return `<section class="card"><h2>${esc(biz.name)} <span class="tag">${esc(t.name)}</span></h2>
    ${own ? '' : '<p class="muted">Another owner runs this place. You can look around but not change anything.</p>'}
    ${editing}
    <table class="ledger">${rows}
    <tr><td>Storage</td><td class="num">${G.storageUsed(biz)} / ${G.storageCap(biz)}</td></tr>
    <tr><td>Layout appeal (market price bonus)</td><td class="num">${L.appeal} (+${Math.min(L.appeal, CONFIG.maxAppealBonus)}%)</td></tr>${cust}</table>
    ${biz.pit && !biz.quarry ? yardCard(app, biz) : ''}
    ${layoutCard(app, biz, L)}
    ${sel && sel.type === 'bench' && own ? benchUpgrade(app, biz, sel) : ''}
    ${sel ? `<p>Selected: <b>${esc(sel.type === 'bench' ? G.MASON.benchTiers[sel.tier || 0].name : sel.type === 'station' ? t.stationName : INTERIOR_ITEMS[sel.type].name)}</b>, ${esc(INTERIOR_ITEMS[sel.type].info)}.${L.items[sel.id] ? ` Here it gives <b>${L.items[sel.id].value}</b> appeal: ${esc(L.items[sel.id].why)}.` : ''}</p>` : ''}
    <button class="primary" data-act="exit">Back to town</button></section>${own ? expandCard(app, biz) : ''}${palette}`;
}
