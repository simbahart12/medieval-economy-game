// Replays a bug report pasted from the game's Report screen.
//
//   npm run replay -- report.txt              replay all steps, check it matches
//   npm run replay -- report.txt --steps 120  stop after step 120
//   npm run replay -- report.txt --trace      print every step
//   npm run replay -- report.txt --out save.json   write the replayed save
//   npm run replay -- report.txt --days 10    keep playing 10 more days after
//
// Use "-" instead of a file name to read the report from stdin.
import { readFileSync, writeFileSync } from 'node:fs';
import * as G from '../src/sim/game.js';
import * as J from '../src/sim/journal.js';
import { findData, unpackData } from '../src/dev/report.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const file = args.find((a, i) => !a.startsWith('--') && !['--steps', '--out', '--days'].includes(args[i - 1]));
if (!file) {
  console.log('Usage: npm run replay -- <report.txt | -> [--steps N] [--trace] [--out save.json] [--days N]');
  process.exit(1);
}

const text = readFileSync(file === '-' ? 0 : file, 'utf8');
const packed = findData(text);
if (!packed) {
  console.error('No game data found in that report (look for a line starting MEG1:).');
  process.exit(1);
}
const data = await unpackData(packed);
const j = data.journal;

console.log(`${data.kind === 'bug' ? 'Bug report' : 'Idea'} from ${data.when} (build ${data.build})`);
console.log(`Note: ${data.note}`);
console.log(`Screen: ${data.ui.scene}, tab ${data.ui.tab} · ${data.ui.device}`);
for (const e of data.errors || []) console.log(`Error on day ${e.day} after step ${e.step}: ${e.message}\n${e.stack}`);

const steps = opt('--steps') !== null ? Number(opt('--steps')) : Infinity;
const trace = args.includes('--trace');
console.log(`\nReplaying ${Math.min(steps, j.actions.length)} of ${j.actions.length} steps...`);

let state;
try {
  state = J.replay(j, steps, (s, i, name, a, r) => {
    if (trace) console.log(`#${i + 1} day ${s.day} ${name}(${a.map((x) => JSON.stringify(x)).join(', ')}) -> ${r && r.ok === false ? `refused: ${r.reason || ''}` : 'ok'} · coin ${s.player.coin}`);
  });
} catch (e) {
  console.error('\nThe replay threw an error:');
  console.error(e.stack);
  process.exit(2);
}

if (steps >= j.actions.length) {
  const same = J.stateHash(state) === data.hash;
  console.log(same ? 'Replay matches the reported game exactly.' : 'WARNING: the replay does not match the reported game (the code may have changed since).');
}
const days = Number(opt('--days') || 0);
for (let i = 0; i < days; i++) G.endDay(state);

const d = G.dateInfo(state);
console.log(`\nNow: ${G.TRADES[state.player.trade].name}, ${d.season} day ${d.dayOfSeason} year ${d.year} (day ${state.day})`);
console.log(`Coin ${state.player.coin} · net worth ${G.netWorth(state)} · town ${state.town.population} people · ${state.stats.built} built`);
for (const b of G.playerBusinesses(state)) console.log(`${b.name}: ${b.workers} workers, stock ${JSON.stringify(b.stock)}`);
console.log('Recent log:');
for (const l of state.log.slice(0, 8)) console.log(`  day ${l.day ?? '?'}: ${l.text}`);

const out = opt('--out');
if (out) {
  writeFileSync(out, G.saveToJson(state));
  console.log(`\nWrote ${out}. Load it in the game with Load save file, or paste it into Dev tools.`);
}
