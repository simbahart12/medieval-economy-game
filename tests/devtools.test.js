import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/sim/game.js';
import * as J from '../src/sim/journal.js';
import { reportText, findData, unpackData } from '../src/dev/report.js';

function play() {
  const s = G.newGame({ trade: 'miner', seed: 5 });
  const j = J.newJournal(s);
  const biz = G.playerBusinesses(s)[0];
  J.perform(s, j, 'hire', [biz.id]);
  for (let i = 0; i < 10; i++) J.perform(s, j, 'endDay');
  J.perform(s, j, 'devCoin', [250]);
  J.perform(s, j, 'devGood', [biz.id, 'stone', 20]);
  J.perform(s, j, 'sell', [biz.id, 'stone', 5]);
  for (let i = 0; i < 5; i++) J.perform(s, j, 'endDay');
  return { s, j };
}

test('replaying the journal rebuilds the same game', () => {
  const { s, j } = play();
  assert.equal(J.stateHash(J.replay(j)), J.stateHash(s));
});

test('replay can stop part way', () => {
  const { j } = play();
  assert.equal(J.replay(j, 11).day, 11);
});

test('a report survives being packed into text and pasted with extra line breaks', async () => {
  const { s, j } = play();
  const text = await reportText({ kind: 'bug', note: 'stone vanished', summary: ['Role: Miner'], data: { journal: j, hash: J.stateHash(s) } });
  assert.match(text, /^\[Bug report\]/);
  const wrapped = text.replace(/(MEG1:.{40})/, '$1\n  ');
  const data = await unpackData(findData(wrapped));
  assert.equal(J.stateHash(J.replay(data.journal)), data.hash);
});

test('the journal restarts from the current state when it gets long', () => {
  const s = G.newGame({ trade: 'lumber', seed: 2 });
  const j = J.newJournal(s);
  for (let i = 0; i <= J.JOURNAL_LIMIT; i++) J.perform(s, j, 'devCoin', [1]);
  assert.equal(j.actions.length, 0);
  assert.equal(J.stateHash(J.replay(j)), J.stateHash(s));
});
