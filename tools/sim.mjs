// Plays games headless on autopilot (only ending days) and prints how each role does.
//
//   npm run sim                         every role, 5 seeds, 60 days
//   npm run sim -- --role miner --days 120 --seeds 10
//   npm run sim -- --set startCoin=800 --set wage=4    try other CONFIG numbers
import * as G from '../src/sim/game.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const days = Number(opt('--days', 60));
const seeds = Number(opt('--seeds', 5));
const role = opt('--role', 'all');

args.forEach((a, i) => {
  if (a !== '--set') return;
  const [path, value] = args[i + 1].split('=');
  const keys = path.split('.');
  let obj = G.CONFIG;
  for (const k of keys.slice(0, -1)) obj = obj[k];
  const last = keys[keys.length - 1];
  if (!(last in obj)) throw new Error(`CONFIG has no ${path}`);
  obj[last] = Number(value);
  console.log(`CONFIG.${path} = ${value}`);
});

const roles = role === 'all' ? G.TRADE_ORDER : [role];
const rows = [];
for (const trade of roles) {
  const r = { trade, coin: 0, worth: 0, built: 0, pop: 0, over: 0, ms: 0 };
  for (let seed = 1; seed <= seeds; seed++) {
    const t0 = performance.now();
    const s = G.newGame({ trade, seed });
    for (let d = 0; d < days && !s.player.gameOver; d++) G.endDay(s);
    r.ms += performance.now() - t0;
    r.coin += s.player.coin;
    r.worth += G.netWorth(s);
    r.built += s.stats.built;
    r.pop += s.town.population;
    if (s.player.gameOver) r.over++;
  }
  rows.push({
    role: G.TRADES[trade].name,
    'avg coin': Math.round(r.coin / seeds),
    'avg net worth': Math.round(r.worth / seeds),
    'avg built': Math.round(r.built / seeds),
    'avg town': Math.round(r.pop / seeds),
    'game overs': r.over,
    'ms/game': Math.round(r.ms / seeds),
  });
}
console.log(`${days} days, ${seeds} seeds each, autopilot`);
console.table(rows);
