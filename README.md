# Medieval Economy Game

Browser prototype of a medieval town economy game. You pick one seat in the
town's building chain (miner, stoneworker, lumber camp, woodworker or builder
hut), and townsfolk run every other seat. Stone and wood go in, new buildings
come out, and the town grows on an isometric map.

## Play

- **Easiest:** `npm run build`, then double-click `dist/game.html`. It is one
  self-contained file with no dependencies.
- **While developing:** `npm start` and open http://localhost:8080 (ES modules
  need a server).

Controls: click a building to go inside, drag to move the map, scroll or use
+ / − to zoom, Space ends the day, R rotates furniture, Esc cancels.

## Reporting bugs and ideas

Tap **Report** at the top of the screen. Pick Bug or Idea, describe it, and
tap Make report. The report is copied (or shown for you to copy); paste it
into the project chat. With "Attach game data" on, it carries every step of
your game since it started, so the exact game can be replayed.

**Dev tools** (Town tab, Game card, or from the Report screen) has cheats
(coin, goods, townsfolk), skip 1/7/30 days, errors caught this session, your
recent reports, and a box to load a pasted report or save.

Command-line tools:

| Command | What it does |
| --- | --- |
| `npm run replay -- report.txt` | Replays a pasted report and checks it ends at the same game. `--steps N` stops early, `--trace` prints every step, `--out save.json` writes the save, `--days N` plays on. |
| `npm run sim` | Plays every role headless on autopilot and prints a table. `--role miner --days 120 --seeds 10`, and `--set startCoin=800` to try other CONFIG numbers. |
| `npm test` | Simulation and dev tool tests. |

## How the code is laid out

The simulation is plain data and rules with no drawing code, so it can be
ported to Godot later and only the rendering is rewritten.

| Folder | What is in it |
| --- | --- |
| `src/sim/data.js` | Every good, recipe, role, building, furniture item and tuning number. Balance changes start here. |
| `src/sim/` | The economy: market prices, businesses and NPC owners, building orders, the town grid, interiors, and the daily turn (`game.js`). The game state is one JSON object, which is also the save format. |
| `src/render/` | Canvas drawing for the town and interiors (placeholder pixel art). Reads state only. |
| `src/ui/panel.js` | The side panel HTML. |
| `src/main.js` | Wires input, views and the panel together. |
| `tests/` | Simulation tests: `npm test` (Node 20+). |
| `tools/build.mjs` | Bundles everything into `dist/game.html`. |
| `src/sim/journal.js`, `src/sim/dev.js` | The action journal used for replays, and the cheats. |
| `src/dev/report.js`, `src/ui/devtools.js` | The report format, and the Report and Dev tools screens. |

## What a day does

1. NPC owners hire, buy inputs and take building orders.
2. Your auto-buy runs, if switched on.
3. Everyone works: miners dig, crafters run their plan, builders build.
4. Goods are sold (yours too, if auto-sell is on).
5. The town uses goods, settlers arrive when homes are free, and new orders go up.
6. Wages build up and are paid every 7 days.
7. Prices move with stock; big moves get a reason on the market board.
