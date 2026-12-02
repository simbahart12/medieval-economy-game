// In-game dev tools: the Report screen (bugs and ideas, with the game data
// attached so the exact game can be replayed) and the Dev tools screen
// (cheats, skip days, caught errors, loading a report or save).
import * as G from '../sim/game.js';
import * as J from '../sim/journal.js';
import { reportText, findData, unpackData } from '../dev/report.js';
import { esc } from './panel.js';

const HISTORY_KEY = 'medieval-economy-game/reports';
const BUILD = globalThis.GAME_BUILD || 'dev';

export function initDevTools({ app, act, render, toast, start, save }) {
  const $ = (sel) => document.querySelector(sel);
  const rep = { kind: 'bug', note: '', attach: true, text: '', busy: false };
  const dv = { loadText: '', steps: '', msg: '' };
  let lastErrorToast = 0;

  // ---------- Catching errors ----------

  function caught(message, stack) {
    app.errors.push({ message: String(message).slice(0, 300), stack: String(stack || '').slice(0, 1500), day: app.state ? app.state.day : null, step: app.journal ? app.journal.actions.length : null });
    if (app.errors.length > 10) app.errors.shift();
    if (Date.now() - lastErrorToast > 5000) {
      lastErrorToast = Date.now();
      toast('Something went wrong. Tap Report to send it to Claude.', 'bad');
    }
  }
  window.addEventListener('error', (e) => caught(e.message, e.error && e.error.stack));
  window.addEventListener('unhandledrejection', (e) => caught(e.reason && e.reason.message || e.reason, e.reason && e.reason.stack));

  // Tapping the dark area around a screen closes it.
  for (const id of ['report', 'devtools']) {
    $(`#${id}`).addEventListener('click', (e) => { if (e.target.id === id) e.target.hidden = true; });
  }

  // ---------- Small helpers ----------

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* clipboard may be blocked in a frame */ }
    const ta = $('#repOut') || $('#devOut');
    if (ta) {
      ta.focus();
      ta.select();
      try { return document.execCommand('copy'); } catch { /* ignore */ }
    }
    return false;
  }

  function history() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch { return []; }
  }
  function remember(entry) {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify([entry, ...history()].slice(0, 8))); } catch { /* full or blocked */ }
  }

  function device() {
    const ua = navigator.userAgent;
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'other';
    const br = ua.match(/(Edg|Firefox|SamsungBrowser|Chrome|Safari)\/(\d+)/);
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches ? ', dark mode' : '';
    return `${window.innerWidth}×${window.innerHeight}, ${os}, ${br ? `${br[1]} ${br[2]}` : 'browser'}${dark}`;
  }

  function where() {
    if (app.scene === 'interior') return `inside ${G.getBusiness(app.state, app.interiorBizId)?.name || 'a building'}`;
    const tabs = { you: 'Business', market: 'Market', orders: 'Orders', town: 'Town' };
    return `town map, ${tabs[app.tab] || app.tab} tab`;
  }

  function summary() {
    const s = app.state;
    const d = G.dateInfo(s);
    const lines = [
      `Role: ${G.TRADES[s.player.trade].name} · ${d.season} day ${d.dayOfSeason}, year ${d.year} (day ${s.day})`,
      `Coin ${s.player.coin} · net worth ${G.netWorth(s)} · town ${s.town.population} people`,
      `Screen: ${where()}`,
      `Device: ${device()}`,
      `Build: ${BUILD}`,
    ];
    if (app.errors.length) lines.push(`Errors caught: ${app.errors.length} (last: ${app.errors[app.errors.length - 1].message})`);
    return lines;
  }

  // ---------- Report screen ----------

  function openReport(kind) {
    if (!app.state) return;
    if (kind) rep.kind = kind;
    rep.text = '';
    $('#report').hidden = false;
    drawReport();
    setTimeout(() => $('#repNote')?.focus(), 50);
  }

  function readForm() {
    const note = $('#repNote');
    if (note) rep.note = note.value;
    const at = $('#repAttach');
    if (at) rep.attach = at.checked;
  }

  function drawReport() {
    const bug = rep.kind === 'bug';
    const box = $('#reportBox');
    if (rep.text) {
      box.innerHTML = `
        <h1>${bug ? 'Bug report' : 'Idea'} ready</h1>
        <p id="repStatus">${rep.copied ? '<b class="good">Copied.</b> Paste it into the project chat.' : 'Copy it, then paste it into the project chat.'}</p>
        <textarea id="repOut" class="dev-text" readonly rows="8">${esc(rep.text)}</textarea>
        <div class="dev-actions">
          <button class="primary" data-dev="repCopy">Copy</button>
          ${navigator.share ? '<button data-dev="repShare">Share…</button>' : ''}
          <button data-dev="repClose">Done</button>
        </div>`;
      return;
    }
    const errs = app.errors.length ? `<p class="muted">${app.errors.length} error${app.errors.length > 1 ? 's were' : ' was'} caught this session and will be included.</p>` : '';
    box.innerHTML = `
      <h1>Report</h1>
      <div class="seg" role="tablist">
        <button class="${bug ? 'on' : ''}" data-dev="repKind" data-k="bug" role="tab" aria-selected="${bug}">Bug</button>
        <button class="${bug ? '' : 'on'}" data-dev="repKind" data-k="idea" role="tab" aria-selected="${!bug}">Idea</button>
      </div>
      <label class="dev-label" for="repNote">${bug ? 'What happened, and what did you expect?' : 'What would you like to see?'}</label>
      <textarea id="repNote" class="dev-text" rows="5" placeholder="${bug ? 'e.g. I delivered a contract but my coin did not go up' : 'e.g. Let miners sell rubble to the builder'}">${esc(rep.note)}</textarea>
      <label class="chk"><input type="checkbox" id="repAttach" ${rep.attach ? 'checked' : ''}> Attach game data so Claude can replay your game</label>
      ${errs}
      <p class="muted">Also sent: ${esc(where())}, day ${app.state.day}, ${esc(device())}.</p>
      <div class="dev-actions">
        <button class="primary" data-dev="repMake" ${rep.busy ? 'disabled' : ''}>Make report</button>
        <button data-dev="repClose">Cancel</button>
        <button data-dev="openDev">Dev tools</button>
      </div>`;
  }

  async function makeReport() {
    readForm();
    if (!rep.note.trim()) {
      toast(rep.kind === 'bug' ? 'Describe the bug first.' : 'Describe your idea first.', 'bad');
      return;
    }
    rep.busy = true;
    drawReport();
    try {
      const data = rep.attach ? {
        v: 1, kind: rep.kind, note: rep.note, build: BUILD, when: new Date().toISOString(),
        ui: { scene: app.scene, tab: app.tab, focusId: app.focusId, interiorBizId: app.interiorBizId, device: device() },
        errors: app.errors, hash: J.stateHash(app.state), journal: app.journal,
      } : null;
      rep.text = await reportText({ kind: rep.kind, note: rep.note, summary: summary(), data });
      remember({ kind: rep.kind, note: rep.note.slice(0, 80), day: app.state.day, text: rep.text });
      rep.note = '';
      rep.copied = false;
      drawReport();
      rep.copied = await copy(rep.text);
      drawReport();
    } catch (e) {
      toast(`Could not make the report: ${e.message}`, 'bad');
    } finally {
      rep.busy = false;
    }
  }

  // ---------- Dev tools screen ----------

  function openDev() {
    if (!app.state) return;
    readForm();
    $('#report').hidden = true;
    $('#devtools').hidden = false;
    drawDev();
  }

  function drawDev() {
    const s = app.state;
    const past = history();
    const goods = G.GOOD_ORDER.map((g) => `<option value="${g}">${esc(G.GOODS[g].short || g)}</option>`).join('');
    const errs = app.errors.length
      ? `<ul class="log">${app.errors.map((e) => `<li class="bad">Day ${e.day}: ${esc(e.message)}</li>`).join('')}</ul>`
      : '<p class="muted">No errors caught this session.</p>';
    $('#devBox').innerHTML = `
      <div class="row"><h1>Dev tools</h1><button data-dev="devClose">Close</button></div>
      <p class="muted">Cheats are recorded like any other action, so replays include them.</p>
      ${dv.msg ? `<p class="good">${esc(dv.msg)}</p>` : ''}

      <h2>Cheats</h2>
      <div class="dev-grid">
        <button data-dev="cheat" data-a="devCoin" data-n="100">+100 coin</button>
        <button data-dev="cheat" data-a="devCoin" data-n="1000">+1,000 coin</button>
        <button data-dev="cheat" data-a="devCoin" data-n="-100">−100 coin</button>
        <button data-dev="cheat" data-a="devPopulation" data-n="5">+5 townsfolk</button>
      </div>
      <div class="row wrap"><select id="devGood" aria-label="Good">${goods}</select>
        <button data-dev="give" data-n="10">+10</button><button data-dev="give" data-n="50">+50</button><button data-dev="give" data-n="-10">−10</button></div>

      <h2>Skip ahead</h2>
      <div class="dev-grid">
        <button data-dev="skip" data-n="1">1 day</button>
        <button data-dev="skip" data-n="7">7 days</button>
        <button data-dev="skip" data-n="30">30 days</button>
      </div>

      <h2>Game info</h2>
      <table class="dev-info">
        <tr><td>Build</td><td>${esc(BUILD)}</td></tr>
        <tr><td>Seed</td><td>${s.seed}</td></tr>
        <tr><td>Day</td><td>${s.day}</td></tr>
        <tr><td>Steps recorded</td><td>${app.journal.actions.length}</td></tr>
        <tr><td>State check</td><td>${J.stateHash(s)}</td></tr>
      </table>
      <div class="row wrap"><button data-dev="copySave">Copy save as text</button></div>

      <h2>Errors</h2>
      ${errs}

      <h2>Load a report or save</h2>
      <p class="muted">Paste a report (from you or Claude) or a save. A report replays the game from its recorded steps.</p>
      <textarea id="devLoad" class="dev-text" rows="3" placeholder="Paste here">${esc(dv.loadText)}</textarea>
      <div class="row wrap"><label class="dev-label" for="devSteps">Stop after step</label><input id="devSteps" type="number" min="0" inputmode="numeric" placeholder="all" value="${esc(dv.steps)}" class="dev-num"><button class="primary" data-dev="load">Load</button></div>

      <h2>Your recent reports</h2>
      ${past.length ? `<ul class="log">${past.map((p, i) => `<li class="dev-past"><span>${p.kind === 'bug' ? 'Bug' : 'Idea'}, day ${p.day}: ${esc(p.note)}</span><button class="sm" data-dev="copyPast" data-i="${i}">Copy</button></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}
      <textarea id="devOut" class="dev-hidden" readonly aria-hidden="true"></textarea>`;
  }

  function afterCheat(msg) {
    save();
    render();
    dv.msg = msg;
    drawDev();
  }

  async function load() {
    dv.loadText = $('#devLoad').value;
    dv.steps = $('#devSteps').value;
    const text = dv.loadText.trim();
    if (!text) return toast('Paste a report or save first.', 'bad');
    try {
      const packed = findData(text);
      if (packed) {
        const data = await unpackData(packed);
        const steps = dv.steps === '' ? Infinity : Math.max(0, Number(dv.steps));
        const state = J.replay(data.journal, steps);
        const journal = { ...data.journal, actions: data.journal.actions.slice(0, Math.min(steps, data.journal.actions.length)) };
        const match = steps === Infinity ? (J.stateHash(state) === data.hash ? ' It matches the reported game.' : ' Warning: it does not match the reported game exactly.') : '';
        start(state, journal);
        toast(`Replayed ${journal.actions.length} steps to day ${state.day}.${match}`, match.includes('Warning') ? 'bad' : 'good');
      } else {
        start(G.loadFromJson(text));
        toast('Save loaded.', 'good');
      }
      dv.loadText = '';
      dv.steps = '';
      $('#devtools').hidden = true;
    } catch (e) {
      toast(`Could not load that: ${e.message}`, 'bad');
    }
  }

  async function copyVia(text, okMsg) {
    const out = $('#devOut');
    if (out) out.value = text;
    toast(await copy(text) ? okMsg : 'Copy was blocked by the browser.', 'good');
  }

  // ---------- Commands ----------

  const cmds = {
    openReport: (d) => openReport(d.k),
    repKind: (d) => { readForm(); rep.kind = d.k; drawReport(); },
    repMake: () => makeReport(),
    repCopy: async () => { rep.copied = await copy(rep.text); drawReport(); if (!rep.copied) toast('Copy was blocked. Select the text and copy it by hand.', 'bad'); },
    repShare: async () => { try { await navigator.share({ title: 'Medieval Economy Game report', text: rep.text }); } catch { /* cancelled */ } },
    repClose: () => { readForm(); rep.text = ''; $('#report').hidden = true; },
    openDev: () => openDev(),
    devClose: () => { dv.msg = ''; $('#devtools').hidden = true; },
    cheat: (d) => {
      act(d.a, Number(d.n));
      afterCheat(d.a === 'devCoin' ? `Coin is now ${app.state.player.coin}.` : `Town is now ${app.state.town.population} people.`);
    },
    give: (d) => {
      const biz = G.playerBusinesses(app.state).find((b) => b.id === app.focusId) || G.playerBusinesses(app.state)[0];
      const good = $('#devGood').value;
      const r = act('devGood', biz.id, good, Number(d.n));
      afterCheat(r.ok ? `${biz.name} now has ${biz.stock[good] || 0} ${G.goodName(good)}.` : r.reason);
    },
    skip: (d) => {
      let n = 0;
      while (n < Number(d.n) && !app.state.player.gameOver) { act('endDay'); n++; }
      afterCheat(`Skipped ${n} day${n === 1 ? '' : 's'}. It is now day ${app.state.day}.`);
    },
    copySave: () => copyVia(G.saveToJson(app.state), 'Save copied.'),
    copyPast: (d) => copyVia(history()[Number(d.i)].text, 'Report copied. Paste it into the project chat.'),
    load: () => load(),
  };

  return {
    handle(cmd, data) {
      const fn = cmds[cmd];
      if (fn) fn(data);
    },
  };
}
