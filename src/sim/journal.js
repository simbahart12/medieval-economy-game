// The journal records every action from a starting save, so a game can be
// replayed step by step (tools/replay.mjs) to reproduce a bug report.
// Plain data, like the rest of the sim.
import * as G from './game.js';
import * as D from './dev.js';

export const ACTIONS = {
  endDay: G.endDay, hire: G.hire, fire: G.fire,
  quarryDig: G.quarryDig, quarryFace: G.quarryFace, quarryJob: G.quarryJob, quarryPay: G.quarryPay,
  quarryRestDay: G.quarryRestDay, quarryMend: G.quarryMend, quarryShore: G.quarryShore, quarryAutoCare: G.quarryAutoCare, quarryAle: G.quarryAle, quarryTrain: G.quarryTrain,
  commissionAccept: G.commissionAccept, greatWorkDeliver: G.greatWorkDeliver, commissionDecline: G.commissionDecline,
  masonMend: G.masonMend, masonTools: G.masonTools, masonBench: G.masonBench, masonSupply: G.masonSupply,
  quarrySite: G.quarrySite, claimBuy: G.claimBuy, claimPit: G.claimPit, claimPump: G.claimPump, buyRank: G.buyRank,
  contractAccept: G.contractAccept, contractDecline: G.contractDecline, contractDeliver: G.contractDeliver,
  changePlan: G.changePlan, setFlag: G.setFlag, buy: G.buy, sell: G.sell,
  playerAcceptOrder: G.playerAcceptOrder, commissionWorkshop: G.commissionWorkshop, moveDoor: G.moveDoor, requestExpansion: G.requestExpansion,
  placeInteriorItem: G.placeInteriorItem, removeInteriorItem: G.removeInteriorItem, moveInteriorItem: G.moveInteriorItem,
  devCoin: D.devCoin, devGood: D.devGood, devPopulation: D.devPopulation,
};

// Past this many actions the journal restarts from the current state, so it never grows without end.
export const JOURNAL_LIMIT = 3000;

export function newJournal(state) {
  return { v: 1, start: G.saveToJson(state), actions: [] };
}

// Runs an action and records it. Each entry is [day, name, args, ok].
export function perform(state, journal, name, args = []) {
  const fn = ACTIONS[name];
  if (!fn) throw new Error(`Unknown action ${name}`);
  const day = state.day;
  const r = fn(state, ...args);
  if (journal) {
    journal.actions.push([day, name, args, r && r.ok === false ? 0 : 1]);
    if (journal.actions.length > JOURNAL_LIMIT) {
      journal.start = G.saveToJson(state);
      journal.actions = [];
    }
  }
  return r;
}

// Rebuilds the state from the journal. `steps` limits how many actions run.
export function replay(journal, steps = Infinity, onStep = null) {
  const state = G.loadFromJson(journal.start);
  const n = Math.min(steps, journal.actions.length);
  for (let i = 0; i < n; i++) {
    const [, name, args] = journal.actions[i];
    const r = ACTIONS[name](state, ...args);
    if (onStep) onStep(state, i, name, args, r);
  }
  return state;
}

// Short fingerprint of a state, to check a replay ends where the game did.
export function stateHash(state) {
  const str = typeof state === 'string' ? state : G.saveToJson(state);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
