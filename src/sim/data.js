// All game content and tuning numbers live here as plain data.
// Nothing in this file knows about drawing, so it can be copied to Godot
// (as a JSON or GDScript dictionary) without changes.

export const GOODS = {
  // resource + quality: goods that are grades of one material show as "Stone (Rough)" etc.
  stone: { name: 'Stone (Rough)', short: 'Stone (Rough)', resource: 'Stone', quality: 'Rough', base: 3, target: 60 },
  // shopOnly: not traded at the market. Quarry shops sell these to walk-in customers;
  // the market price is set by how much the shops hold (target = a healthy amount).
  goodstone: { name: 'Stone (Good)', short: 'Stone (Good)', resource: 'Stone', quality: 'Good', base: 7, target: 20, shopOnly: true },
  finestone: { name: 'Stone (Fine)', short: 'Stone (Fine)', resource: 'Stone', quality: 'Fine', base: 18, target: 8, shopOnly: true },
  log: { name: 'Logs', short: 'Logs', base: 4, target: 60 },
  block: { name: 'Block (Rough)', short: 'Block (Rough)', resource: 'Block', quality: 'Rough', base: 14, target: 40 },
  // Better blocks are cut from better stone; like better stone, they sell at the mason's shop.
  goodblock: { name: 'Block (Good)', short: 'Block (Good)', resource: 'Block', quality: 'Good', base: 32, target: 15, shopOnly: true },
  fineblock: { name: 'Block (Fine)', short: 'Block (Fine)', resource: 'Block', quality: 'Fine', base: 70, target: 6, shopOnly: true },
  // Offcuts and cracked stone. Not graded: better stone just leaves more of it.
  rubble: { name: 'Rubble', short: 'Rubble', base: 2, target: 80 },
  plank: { name: 'Planks', short: 'Planks', base: 5, target: 80 },
  beam: { name: 'Beams', short: 'Beams', base: 12, target: 30 },
  door: { name: 'Doors and shutters', short: 'Doors', base: 25, target: 10 },
};
// Carved stone products. Each comes in three grades, cut from blocks of that grade,
// and each needs its own station in the mason's yard. Rough ones trade at the market;
// Good and Fine ones sell at the mason's shop. Prices are first guesses.
export const PRODUCTS = {
  lintel: { name: 'Lintel', blocks: 2, labor: 2, base: [40, 90, 190], target: 10, station: 'trestle' },
  hearth: { name: 'Hearthstone', blocks: 1, labor: 2, base: [22, 48, 100], target: 10, station: 'slab' },
  grave: { name: 'Gravestone', blocks: 1, labor: 3, base: [26, 55, 115], target: 6, station: 'letterbench' },
  millstone: { name: 'Millstone', blocks: 3, labor: 4, base: [60, 130, 270], target: 4, station: 'millframe' },
  column: { name: 'Column', blocks: 4, labor: 5, base: [80, 170, 350], target: 4, station: 'lathe' },
  statue: { name: 'Statue', blocks: 5, labor: 8, base: [110, 240, 520], target: 3, station: 'stand' },
};
export const GRADES = ['Rough', 'Good', 'Fine'];
export const BLOCK_OF = { Rough: 'block', Good: 'goodblock', Fine: 'fineblock' };
// Good id for a product at a grade: lintel, goodlintel, finelintel.
export function productId(p, grade) {
  return grade === 'Rough' ? p : `${grade.toLowerCase()}${p}`;
}
for (const [p, d] of Object.entries(PRODUCTS)) {
  GRADES.forEach((grade, i) => {
    const label = `${d.name} (${grade})`;
    GOODS[productId(p, grade)] = { name: label, short: label, resource: d.name, quality: grade, base: d.base[i], target: Math.max(2, Math.round(d.target / (i + 1))), shopOnly: i > 0, product: p };
  });
}

// How a good reads inside a sentence: graded goods keep "Stone (Good)", others go lower case.
export function goodName(id) {
  return GOODS[id].quality ? GOODS[id].short : GOODS[id].short.toLowerCase();
}
export const GOOD_ORDER = ['stone', 'goodstone', 'finestone', 'log', 'block', 'goodblock', 'fineblock', 'rubble', 'plank', 'beam', 'door',
  ...Object.keys(PRODUCTS).flatMap((p) => GRADES.map((g) => productId(p, g)))];

// labor = worker-labor points one batch takes.
export const RECIPES = {
  // Mason cuts: the stone's grade sets the block's grade. Skill decides how many crack
  // and whether a Good or Fine cut comes out a grade off (see MASON).
  block: { name: 'Cut Block (Rough)', inputs: { stone: 2 }, outputs: { block: 1 }, labor: 1, grade: 'Rough' },
  goodblock: { name: 'Cut Block (Good)', inputs: { goodstone: 2 }, outputs: { goodblock: 1 }, labor: 2, grade: 'Good' },
  fineblock: { name: 'Cut Block (Fine)', inputs: { finestone: 2 }, outputs: { fineblock: 1 }, labor: 3, grade: 'Fine' },
  plank: { name: 'Planks (2)', inputs: { log: 1 }, outputs: { plank: 2 }, labor: 2 },
  beam: { name: 'Beam', inputs: { log: 2 }, outputs: { beam: 1 }, labor: 2 },
  door: { name: 'Door or shutter', inputs: { plank: 4 }, outputs: { door: 1 }, labor: 2 },
};

// Carving: a product of a grade from blocks of the same grade. Finer grades take longer.
export const CARVE_RECIPES = [];
for (const [p, d] of Object.entries(PRODUCTS)) {
  GRADES.forEach((grade, i) => {
    const id = productId(p, grade);
    RECIPES[id] = { name: `Carve ${d.name} (${grade})`, inputs: { [BLOCK_OF[grade]]: d.blocks }, outputs: { [id]: 1 }, labor: Math.round(d.labor * (1 + 0.5 * i)), grade, product: p };
    CARVE_RECIPES.push(id);
  });
}

// The five playable roles of the first slice.
// kind: extract (makes goods from land), craft (turns goods into goods), build (fills building orders).
export const TRADES = {
  miner: {
    name: 'Miner', site: 'Quarry', kind: 'extract', quarry: true,
    outputs: ['stone', 'goodstone', 'finestone'], startWorkers: 3, baseStorage: 30, stationName: 'Quarry winch',
    blurb: 'Dig stone from the quarry pit, go deeper for better grades, train your crew and fill contracts.',
  },
  lumber: {
    name: 'Lumber camp', site: 'Lumber camp', kind: 'extract', yieldPerWorker: { log: 3 },
    outputs: ['log'], startWorkers: 3, baseStorage: 30, stationName: 'Chopping block',
    blurb: 'Fell trees and sell logs to the woodworkers.',
  },
  stoneworker: {
    name: 'Stoneworker', site: 'Mason yard', kind: 'craft', recipes: ['block', 'goodblock', 'fineblock', ...CARVE_RECIPES], laborPerWorker: 2,
    outputs: ['block', 'goodblock', 'fineblock', 'rubble', ...CARVE_RECIPES], startWorkers: 2, yard: [4, 3], defaultPlan: { block: 4 }, baseStorage: 30, stationName: "Mason's bench",
    blurb: 'Buy stone and cut it into blocks. Better stone and better masons make better blocks; offcuts become rubble.',
  },
  woodworker: {
    name: 'Woodworker', site: 'Woodshop', kind: 'craft', recipes: ['plank', 'beam', 'door'], laborPerWorker: 4,
    outputs: ['plank', 'beam', 'door'], startWorkers: 3, defaultPlan: { plank: 4, beam: 1, door: 1 }, baseStorage: 30, stationName: 'Saw bench',
    blurb: 'Buy logs and make planks, beams and doors.',
  },
  builder: {
    name: 'Builder hut', site: 'Builder hut', kind: 'build', laborPerWorker: 1,
    outputs: [], startWorkers: 2, baseStorage: 100, stationName: 'Drafting table',
    blurb: 'Take building orders, buy materials, and raise new buildings in town.',
  },
};
export const TRADE_ORDER = ['miner', 'stoneworker', 'lumber', 'woodworker', 'builder'];

// Building types on the town map. w/h = footprint in plots.
export const BUILDING_TYPES = {
  market: { name: 'Market square', w: 2, h: 2, buildable: false },
  quarry: { name: 'Quarry', w: 2, h: 2, buildable: false, interior: [4, 4], pit: [4, 3] },
  lumbercamp: { name: 'Lumber camp', w: 1, h: 1, buildable: false, interior: [6, 6] },
  cottage: {
    name: 'Timber cottage', w: 1, h: 1, buildable: true, housing: 4,
    materials: { beam: 6, plank: 30, door: 2 }, buildDays: 4, interior: [4, 4],
  },
  workshop: {
    name: 'Workshop', w: 1, h: 1, buildable: true,
    materials: { block: 20, beam: 8, plank: 30, door: 2 }, buildDays: 7, interior: [6, 6],
  },
  townhouse: {
    name: 'Stone townhouse', w: 1, h: 1, buildable: true, housing: 8, floors: 2,
    materials: { block: 40, beam: 12, plank: 40, door: 3 }, buildDays: 12, interior: [6, 8],
  },
};

// Things an owner can place inside a building. cost is paid in goods
// (taken from your stock first, the rest bought at market price).
export const INTERIOR_ITEMS = {
  station: { name: 'Work station', w: 2, h: 1, slots: 2, cost: { plank: 4, block: 2 }, info: '+2 worker places' },
  chest: { name: 'Chest', w: 1, h: 1, storage: 40, cost: { plank: 4 }, info: '+40 storage' },
  rack: { name: 'Storage rack', w: 2, h: 1, storage: 80, cost: { beam: 2, plank: 2 }, info: '+80 storage' },
  shelf: { name: 'Display shelf', w: 1, h: 1, appeal: 5, cost: { plank: 6 }, info: '+5 appeal' },
  counter: { name: 'Counter', w: 2, h: 1, appeal: 4, cost: { block: 2, plank: 3 }, info: '+4 appeal' },
  sign: { name: 'Sign', w: 1, h: 1, appeal: 3, cost: { plank: 2 }, info: '+3 appeal' },
  // Goes in a quarry pit, not a building.
  winch: { name: 'Winch', w: 1, h: 1, pit: true, cost: { beam: 2, plank: 2 }, info: '+10% stone and digging' },
  sorter: { name: 'Sorting table', w: 2, h: 1, pit: true, cost: { plank: 6, block: 2 }, info: 'more Good and Fine stone' },
  shed: { name: 'Stone shed', w: 2, h: 1, pit: true, storage: 60, cost: { beam: 3, plank: 6 }, info: '+60 storage' },
  pump: { name: 'Pump', w: 1, h: 1, pit: true, cost: { beam: 2, plank: 4 }, info: 'drains floodwater' },
  // Go in a mason's work yard, not the shop.
  bench: { name: 'Banker bench', w: 2, h: 1, yard: true, slots: 2, cost: { plank: 4, block: 2 }, info: '+2 mason places' },
  sawpit: { name: 'Saw pit', w: 2, h: 1, yard: true, cost: { beam: 2, plank: 4 }, info: '+15% cutting work' },
  frame: { name: 'Lifting frame', w: 1, h: 1, yard: true, cost: { beam: 3, plank: 2 }, info: 'fewer cracks at benches next to it' },
  // Carving stations, one per product. Each lets the yard carve up to 2 of that product a day.
  trestle: { name: 'Lintel trestle', w: 2, h: 1, yard: true, carves: 'lintel', cost: { beam: 2, plank: 4 }, info: 'carve lintels' },
  slab: { name: 'Dressing slab', w: 1, h: 1, yard: true, carves: 'hearth', cost: { block: 2, plank: 2 }, info: 'carve hearthstones' },
  letterbench: { name: 'Lettering bench', w: 2, h: 1, yard: true, carves: 'grave', cost: { plank: 6, block: 1 }, info: 'carve gravestones' },
  millframe: { name: 'Millstone frame', w: 2, h: 2, yard: true, carves: 'millstone', cost: { beam: 4, plank: 6 }, info: 'carve millstones' },
  lathe: { name: 'Column lathe', w: 2, h: 1, yard: true, carves: 'column', cost: { beam: 5, plank: 4, door: 1 }, info: 'turn columns' },
  stand: { name: "Sculptor's stand", w: 1, h: 1, yard: true, carves: 'statue', cost: { beam: 3, block: 3 }, info: 'carve statues' },
  plinth: { name: 'Display plinth', w: 1, h: 1, appeal: 6, cost: { block: 2 }, info: '+6 appeal, shows off carved work' },
  stack: { name: 'Stone stack', w: 2, h: 1, yard: true, storage: 60, cost: { beam: 2, plank: 4 }, info: '+60 storage, +10% work at benches next to it' },
};
export const INTERIOR_ORDER = ['station', 'chest', 'rack', 'shelf', 'counter', 'sign'];
// A quarry's building has no work stations: the pit sets the crew size.
export const QUARRY_FLOOR_ORDER = ['chest', 'rack', 'shelf', 'counter', 'sign'];
export const MASON_FLOOR_ORDER = ['chest', 'rack', 'shelf', 'plinth', 'counter', 'sign'];
export const PIT_ORDER = ['winch', 'sorter', 'shed', 'pump'];
export const YARD_ORDER = ['bench', 'sawpit', 'frame', 'stack', 'trestle', 'slab', 'letterbench', 'millframe', 'lathe', 'stand'];

// Making a building's floor or a quarry pit bigger, one strip of tiles at a time.
// Each strip is an order for a builder: materials per tile, plus build days.
export const EXPANSION = {
  floor: { name: 'Shop extension', perTile: { plank: 3, block: 2 }, tilesPerDay: 2, max: [8, 8] },
  pit: { name: 'Pit extension', yardName: 'Yard extension', perTile: { beam: 1, plank: 2 }, tilesPerDay: 2, max: [8, 8] },
};

// Walk-in customers at a shop. They buy goods the market does not trade (Good and Fine stone)
// and pay the full price.
export const CUSTOMERS = {
  perFloorTile: 0.08, // customers a day for each tile of shop floor
  buys: [1, 3], // units each customer wants
  wants: { goodstone: 0.7, finestone: 0.3 }, // what they come for (quarry shops)
  wantsBy: { stoneworker: { goodblock: 0.3, fineblock: 0.1, goodhearth: 0.12, goodgrave: 0.12, goodlintel: 0.1, finehearth: 0.04, finegrave: 0.05, goodmillstone: 0.04, goodcolumn: 0.04, finelintel: 0.03, finecolumn: 0.02, goodstatue: 0.02, finestatue: 0.01, finemillstone: 0.01 } }, // other shops
};

// How a shop's layout draws customers. Customers come in at the door and need
// open floor to walk on; only items they can reach count.
export const LAYOUT = {
  nearCounter: 2, // a display shelf this close to a counter (in tiles) sells better
  nearCounterMult: 1.6,
  shelfAlone: 0.5, // a shelf with no counter in reach
  signFrontOnly: true, // signs only work along the door wall (x = 0), by the street
  freeTarget: 0.4, // share of the floor customers need open; less feels crowded
  noCounterMult: 0.3, // customers who find nowhere to pay mostly turn round
  half: 40, // layout appeal giving +50% customers (diminishing: +100% at most)
  maxCustomerBonus: 1,
};

// Tuning knobs. Everything about pace and balance is here.
export const CONFIG = {
  gridSize: 28,
  roadEvery: 3, // a road every 3rd row and column, so every plot touches a road
  townCenter: 14, // the market square spans plots 13 and 14
  startRadius: 4,
  radiusSteps: [ // buildable land grows with population
    { pop: 28, radius: 7 },
    { pop: 55, radius: 10 },
    { pop: 90, radius: 13 },
  ],
  startPopulation: 14,
  startCoin: 300,
  npcStartCoin: 300,
  daysPerWeek: 7,
  daysPerSeason: 30,
  seasons: ['Spring', 'Summer', 'Autumn', 'Winter'],
  wagePerDay: 3, // per worker, paid at week end
  crewSize: 2, // build days in BUILDING_TYPES assume this many builders
  orderMarkup: 1.3, // order pays base material value x this
  laborFeePerDay: 10, // plus this per build day
  orderDeposit: 0.5, // share of the payment the client pays when a builder takes the order
  orderExpiryDays: 12, // unclaimed orders vanish after this
  workshopOrderEvery: 10, // days between town workshop orders
  workshopOrderMinPop: 20,
  townhouseMinPop: 30,
  townhouseChance: 0.35,
  popGrowthChance: 0.5, // chance per day a settler arrives when homes are free
  townUsePer10Pop: { stone: 1, log: 1, block: 1, plank: 1, rubble: 2, lintel: 0.2, hearth: 0.2, grave: 0.1, millstone: 0.05, column: 0.05, statue: 0.03 }, // daily household use (shop customers buy the better stone)
  marketSpread: 0.9, // sellers get this share of the market price
  priceElasticity: 0.6,
  priceMin: 0.4,
  priceMax: 3,
  priceSmoothing: 0.5,
  traderShare: 0.05, // outside traders import/export this share of healthy stock per day
  noteThreshold: 0.08, // price moves of 8%+ get a note on the market board
  maxAppealBonus: 20, // layout appeal points = % sale price bonus at the market, capped
  ownershipUnlocks: [1500, 4000, 9000], // net worth needed to own a 2nd, 3rd, 4th building
  bankruptDays: 30, // days in debt before you lose
};

// The quarry (miner role). All numbers are first guesses for tuning.
export const QUARRY = {
  digRate: 3, // stone per novice worker per day on the surface
  pitTilesPerMiner: 3, // the pit's size sets how many miners can work it
  winchBonus: 0.1, // each winch: +10% stone and shaft digging
  maxWinches: 4,
  sorterEye: 0.05, // each sorting table turns this share of rough stone into better grades
  maxSorters: 2,
  // Tools wear as the crew works. Below 'blunt' condition, output drops toward minMult.
  tools: { wearPerMiner: 1, blunt: 60, minMult: 0.55, mendCoinPerPoint: 0.25, mendPlankPer: 30 },
  // Timber supports hold the pit walls. They rot faster the deeper you are.
  // Cave-in chance a day = (layer + 1) x caveRisk x (1 - supports/100)^2.
  supports: { wearBase: 0.8, wearPerLayer: 0.7, caveRisk: 0.03, logPer: 5, hurtDays: [3, 6], caveMorale: -15 },
  // Water collects in the deepest layer (not the surface shelf). It slows work there.
  water: { pumpRate: 7, maxPumps: 3 },
  // How each season changes the quarry. water = floodwater added a day.
  seasons: {
    Spring: { output: 1, dig: 1, water: 5, morale: 0, customers: 1, note: 'Spring rains fill the pit with water.' },
    Summer: { output: 1.1, dig: 1.1, water: -3, morale: 5, customers: 1.2, note: 'Long dry days: good working weather.' },
    Autumn: { output: 1, dig: 1, water: 3, morale: 0, customers: 1, note: 'Autumn rain: watch the water.' },
    Winter: { output: 0.75, dig: 0.6, water: -1, morale: -10, customers: 0.7, note: 'Frozen ground: slow work and a cold, grumpy crew.' },
  },
  scrapYield: 0.25, // output share from a worked-out layer (rough stone only)
  // mix = share of rough, good, fine stone. yield = hauling speed. digWork = worker-days to reach it.
  layers: [
    { name: 'Surface shelf', stone: 500, mix: [0.85, 0.15, 0], yield: 1, digWork: 0, digCost: 0 },
    { name: 'Grey bed', stone: 900, mix: [0.6, 0.33, 0.07], yield: 0.9, digWork: 40, digCost: 120 },
    { name: 'Blue seam', stone: 1400, mix: [0.4, 0.42, 0.18], yield: 0.8, digWork: 70, digCost: 300 },
    { name: 'Deep marble', stone: 2200, mix: [0.25, 0.4, 0.35], yield: 0.7, digWork: 110, digCost: 700 },
  ],
  // xp = days worked. yield = output multiplier. eye = share of rough stone turned into better finds.
  levels: [
    { name: 'Novice', xp: 0, yield: 1, eye: 0 },
    { name: 'Hand', xp: 20, yield: 1.15, eye: 0.05 },
    { name: 'Skilled', xp: 60, yield: 1.3, eye: 0.1 },
    { name: 'Master', xp: 140, yield: 1.5, eye: 0.18 },
  ],
  experiencedHireChance: 0.25,
  mentorXp: 1.5, // novices and hands learn faster with a master on the crew
  trainCost: 20,
  trainXp: 10,
  startMorale: 65,
  moraleMin: 0.75, // output multiplier at 0 morale
  moraleMax: 1.1, // and at 100
  moraleDrift: 0.2, // share of the gap to the target closed each day
  pay: {
    low: { name: 'Low', wage: 2, morale: 35 },
    fair: { name: 'Fair', wage: 3, morale: 60 },
    good: { name: 'Good', wage: 4, morale: 80 },
  },
  restDayMorale: 15,
  digMorale: -5,
  aleCost: 2, // per worker
  aleMorale: 12,
  aleEveryDays: 7,
  quitBelow: 25,
  quitChance: 0.1,
  poachBelow: 50, // skilled or better workers below this morale may be lured away at week end
  poachChance: 0.3,
  // Contracts
  maxOffers: 3,
  maxActive: 3,
  offerEvery: 3,
  offerDays: 5,
  contractDays: [8, 15],
  contractQty: { stone: [30, 60], goodstone: [12, 30], finestone: [4, 12] },
  contractPremium: 1.4, // pay = qty x base price x this, plus reputation bonus
  // Contracts: a steady weekly supply for a number of seasons.
  supplyChance: 0.5, // share of new offers that are contracts rather than buy orders
  supplyQty: { stone: [8, 18], goodstone: [4, 9], finestone: [2, 5] }, // per week
  supplySeasons: [2, 4],
  supplyPremium: 1.25, // a little less per stone than a buy order, but steady
  supply: { missRep: 3, cancelShare: 0.34, repPerSeason: 3 },
  repPremiumDiv: 250, // +0.4 at 100 reputation
  startRep: 20,
  repGain: 4,
  repLoss: 8,
  failPayShare: 0.6,
  repTiers: [
    { min: 0, name: 'Unknown' }, { min: 20, name: 'Known' }, { min: 40, name: 'Trusted' }, { min: 70, name: 'Renowned' },
  ],
  clients: [
    { name: 'Widow Hale', note: 'a garden wall', goods: ['stone'] },
    { name: 'The town watch', note: 'rebuilding the well', goods: ['stone', 'goodstone'] },
    { name: 'Brother Anselm', note: 'chapel repairs', goods: ['goodstone', 'finestone'] },
    { name: 'The miller', note: 'a new millstone bed', goods: ['goodstone'] },
    { name: 'A sculptor from the city', note: 'a statue for the square', goods: ['finestone'], minRep: 30 },
    { name: "The lord's steward", note: 'a new gatehouse', goods: ['goodstone', 'finestone'], minRep: 45 },
  ],
  minerNames: ['Garth', 'Mabel', 'Ulf', 'Brenna', 'Odo', 'Nell', 'Piers', 'Ysolde', 'Tam', 'Ingrid', 'Royce', 'Hett', 'Corin', 'Wyn', 'Dagny', 'Fenn'],
};

// Ranks: every profession has five. They are earned (checked each week end);
// you can also buy into a profession part way up if its top owner is high enough.
// All numbers are first guesses for tuning.
export const RANKS = {
  names: {
    miner: ['Pit owner', 'Quarry master', 'Mine owner', 'Mining company', 'Guild-ranked company'],
    stoneworker: ['Rough-hewer', 'Banker mason', 'Freemason', 'Master mason', 'Master of works'],
    other: ['Small business', 'Established', 'Master', 'Company', 'Guild-ranked'],
  },
  // What it takes to earn each rank (index = rank - 1). Claims and reputation only count for quarries.
  needs: [
    null,
    { worth: 1000, days: 30 },
    // Quarries: claims and reputation. Masons: blocks cut and the best mason on the crew.
    { worth: 3000, claimSeason: true, rep: 20, cutGood: 60, crewLevel: 2 },
    { worth: 8000, claims: 3, rep: 40, cutFine: 25, crewLevel: 3 },
    { worth: 20000, rep: 70, guild: true, greatWork: 1 }, // masons also need a great work they helped finish
  ],
  buyPrice: { 2: 1500, 3: 4000 },
  royalty: [10, 20, 40, 80, 160], // the lord's cut each week, by rank
  royaltyPerClaim: 5,
  royaltyPerPit: 5, // per pit dug in a claim
  assetShare: 0.5, // furniture and extensions count for this share of their cost in net worth
  claimRank: 2, // rank 1 may own one claim; this rank is needed to own more claims, or a 2nd building in the same trade
  npcStartRank: 2, // the town's other owners are established businesses
};

// Mining claims: rock outcrops outside town that any quarry can buy and dig.
// Farther claims hold more and better stone, but carts take days to bring it in.
// All numbers are first guesses for tuning.
export const CLAIMS = {
  size: 2, // claims take up 2x2 plots on the map, like a quarry in town
  minersPerPit: 3,
  pitBase: 150, // coin for the 2nd pit in a claim (the 1st comes with the claim)
  pitGrowth: 1.5, // each further pit costs this much more than the last
  maxPits: 5,
  haulPerDay: 2, // coin per cart load per day on the road
  npcRate: 0.8, // stone per NPC miner, as a share of digRate
  npcBuyChance: 0.2, // a week, for a town quarry run by someone else with coin to spare
  npcPitChance: 0.15,
  npcMaxPits: 3,
  npcCoinBuffer: 200,
  rivalChance: 0.08, // a week: an outside company buys a free claim
  rivalMax: 2,
  rivalKeepFree: 3, // outsiders leave at least this many claims for the town
  rivalLeaveChance: 0.25, // a season: an outsider gives a claim up
  rivals: ['Harrow Stone Company', 'The Vell brothers', 'Dunmere Masons'],
  // x, y = plot on the map edge. travel = days by cart. stone = size of each layer. bonus = share of rough stone that is better here.
  sites: [
    { id: 'greycrag', name: 'Grey Crag', x: 26, y: 11, travel: 1, price: 300, stone: 1, bonus: 0 },
    { id: 'hollow', name: 'Hollow Ridge', x: 26, y: 17, travel: 1, price: 400, stone: 1.1, bonus: 0.05 },
    { id: 'raven', name: 'Raven Scar', x: 26, y: 4, travel: 2, price: 550, stone: 1.3, bonus: 0.1 },
    { id: 'oldtor', name: 'Old Tor', x: 21, y: 26, travel: 2, price: 650, stone: 1.4, bonus: 0.12 },
    { id: 'whitefell', name: 'Whitefell', x: 26, y: 25, travel: 3, price: 850, stone: 1.6, bonus: 0.18 },
  ],
};

export const NPC_NAMES = [
  'Aldric', 'Berta', 'Cedric', 'Dunstan', 'Edith', 'Godwin', 'Hilda', 'Ivo', 'Joan', 'Leofric',
  'Matilda', 'Osric', 'Rowena', 'Sigrid', 'Tobin', 'Wulfric', 'Agnes', 'Bram', 'Elske', 'Harald',
];

// The mason yard. All numbers are first guesses for tuning.
export const MASON = {
  // xp = days worked. speed = work multiplier. crack = chance a cut cracks into rubble.
  // botch = chance a Good or Fine cut comes out a grade lower. eye = chance a Good cut comes out Fine.
  levels: [
    { name: 'Novice', xp: 0, speed: 1, crack: 0.12, botch: 0.25, eye: 0 },
    { name: 'Journeyman', xp: 20, speed: 1.15, crack: 0.07, botch: 0.1, eye: 0.03 },
    { name: 'Skilled', xp: 60, speed: 1.3, crack: 0.04, botch: 0.03, eye: 0.06 },
    { name: 'Master', xp: 140, speed: 1.5, crack: 0.015, botch: 0, eye: 0.12 },
  ],
  crackGrade: { Rough: 1, Good: 1.3, Fine: 1.6 }, // finer work cracks more often
  rubble: { Rough: 1, Good: 2, Fine: 3 }, // offcuts per good cut; a crack turns each stone or block used to this much rubble
  perStation: 2, // carvings of one product a day per station
  // Commissions: custom carved pieces by a deadline, paid well over the shop price.
  commissions: {
    offerChance: 0.15, // a day
    offerDays: 5, // an offer waits this long for an answer
    maxOffers: 2,
    maxActive: 3,
    days: [10, 21], // time to finish
    payMult: 1.5, // times the base price
    roughShare: 0.2,
    fineShare: 0.3, // share of Fine requests once reputation is high enough
    fineRep: 30,
    repDone: 3,
    repFail: 6,
    clients: [
      { name: 'The Ashby family', note: 'a gravestone for their grandmother', goods: ['grave'] },
      { name: 'A cloth merchant', note: 'a new fireplace', goods: ['hearth', 'lintel'] },
      { name: 'The miller', note: 'a new pair of millstones', goods: ['millstone'] },
      { name: 'The innkeeper', note: 'a grand front door', goods: ['lintel', 'column'] },
      { name: 'Brother Anselm', note: 'chapel repairs', goods: ['column', 'lintel', 'statue', 'grave'], minRep: 20 },
      { name: 'The town council', note: 'a fountain for the square', goods: ['statue', 'column'], minRep: 40 },
      { name: "The lord's steward", note: 'the manor hall', goods: ['lintel', 'column', 'statue', 'hearth'], minRep: 55 },
    ],
  },
  sawpitBonus: 0.15, // extra cutting work per saw pit
  maxSawpits: 2,
  // Yard layout: what stands right next to a bench (touching, diagonals count) helps the two masons there.
  stackBonus: 0.1, // a stone stack next to a bench: stone close at hand, +10% work
  frameCrack: 0.7, // a lifting frame next to a bench: stones lowered gently, fewer cracks
  maxFrames: 99,
  // Chisels, mallets and saws. Condition wears with every cut; blunt tools work slower and crack more.
  tools: {
    wearPerCut: 0.6, // condition lost per cut (times the tier's wear)
    blunt: 50, // below this, tools start to hurt
    mendCoinPerPoint: 0.5, // times the tier's mendMult
    tiers: {
      common: { name: 'Common tools', cost: 0, speed: 1, crack: 1, wear: 1, mendMult: 1, fine: false },
      good: { name: 'Good tools', cost: 250, speed: 1.1, crack: 0.8, wear: 0.8, mendMult: 1.5, fine: true },
      master: { name: "Master's tools", cost: 900, speed: 1.2, crack: 0.6, wear: 0.6, mendMult: 2.5, fine: true },
    },
    order: ['common', 'good', 'master'],
  },
  // Banker benches can be upgraded. Each tier helps the two masons who work at it.
  benchTiers: [
    { name: 'Banker bench', speed: 0, crack: 1 },
    { name: 'Oak bench', speed: 0.1, crack: 0.9, cost: { coin: 120, beam: 2 } },
    { name: "Master's bench", speed: 0.2, crack: 0.8, cost: { coin: 350, beam: 4, block: 4 } },
  ],
  wageByLevel: [0, 1, 2, 3], // extra coin a day on top of the pay level, by mason level
  underpaidMorale: 6, // morale lost per level above novice when pay is below Good
  // Standing stone deliveries from an outside quarry: a weekly fee, then each stone at a fixed price.
  supply: {
    goods: ['stone', 'goodstone', 'finestone'],
    fee: 10, // coin a week per standing order
    premium: 1.25, // price per stone = base price x this
    sizes: [5, 10, 20, 30],
  },
  masonNames: ['Aldo', 'Bertha', 'Cuthbert', 'Edda', 'Fulk', 'Gisla', 'Hamo', 'Isolde', 'Jory', 'Kendra', 'Lambert', 'Maud', 'Osric', 'Petra', 'Rolf', 'Sibyl'],
};

// Great works: long town projects built in stages. Each stage asks for stone goods;
// masons of the rank below deliver from stock, paid per piece, and share a bonus at the end.
// Other masons in the region keep delivering too, so a stage finishes even without you.
// All numbers are first guesses for tuning.
export const GREAT_WORKS = {
  minRank: 4, // Master mason and up may deliver
  firstDay: 45, // the first work is announced from this day
  gap: 40, // days between one work finishing and the next being announced
  payMult: 1.25, // per piece delivered, times the base price
  npcFinish: 2, // other masons alone would fill a stage in this many times its days
  shareForCredit: 0.1, // deliver this share of a finished work to count it toward rank 5
  repDone: 8, // reputation for a work you helped finish (with credit)
  works: [
    {
      id: 'wall', name: 'Town wall', effect: 'Settlers arrive faster', pop: 0.15, bonus: 600,
      stages: [
        { name: 'Footings', days: 30, needs: { block: 80, rubble: 60 } },
        { name: 'Curtain wall', days: 40, needs: { block: 120, goodblock: 30 } },
        { name: 'Gatehouse', days: 30, needs: { goodblock: 30, goodlintel: 6, goodcolumn: 2 } },
      ],
    },
    {
      id: 'bridge', name: 'Stone bridge', effect: 'Households use 15% more goods (more trade)', use: 0.15, bonus: 900,
      stages: [
        { name: 'Piers', days: 30, needs: { block: 100, goodblock: 40 } },
        { name: 'Arches', days: 40, needs: { goodblock: 60, goodlintel: 10 } },
        { name: 'Parapets', days: 30, needs: { goodblock: 30, fineblock: 10, goodstatue: 1 } },
      ],
    },
    {
      id: 'tower', name: 'Church tower', effect: 'Shops get 15% more walk-in customers', customers: 0.15, bonus: 1400,
      stages: [
        { name: 'Base', days: 30, needs: { goodblock: 80, block: 60 } },
        { name: 'Belfry', days: 40, needs: { fineblock: 30, finecolumn: 4, finelintel: 4 } },
        { name: 'Spire and saints', days: 40, needs: { fineblock: 20, finestatue: 3 } },
      ],
    },
  ],
};
