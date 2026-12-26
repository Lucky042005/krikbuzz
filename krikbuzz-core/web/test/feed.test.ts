import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { reduce, connectFeed, requiredRate, type State } from '../lib/feed.ts';

const ball = (seq: number) => ({ type: 'ball', seq, data: { totalRuns: 1 } });
const empty: State = { balls: [], lastSeq: 0, status: 'live' };

test('ordering, duplicates, gaps, commentary and required rate', () => {
  const one = reduce(empty, ball(1)) as State;
  assert.equal(reduce(one, ball(1)), one);
  assert.equal(reduce(one, ball(3)), 'gap');
  const said = reduce(one, { type: 'commentary', ballSeq: 1, data: { commentary: 'Nicely done.' } }) as State;
  assert.equal(said.balls[0].commentary, 'Nicely done.');
  assert.equal(requiredRate(14, 2, 108), 6);
  assert.equal(requiredRate(null, 2, 6), null);
});

test('chat is de-duplicated and the leaderboard is replaced', () => {
  const msg = { type: 'chat', data: { id: 1, name: 'a', text: 'hi' } };
  const s = reduce(reduce(empty, msg) as State, msg) as State;
  assert.equal(s.chat!.length, 1);
  assert.deepEqual((reduce(s, { type: 'leaderboard', data: [{ name: 'a' }] }) as State).board, [{ name: 'a' }]);
  assert.equal(s.lastSeq, 0);
});

test('reconnects from the last sequence, recovers missed balls and patches commentary', async () => {
  const sockets: any[] = [];
  class Fake { url: string; onopen: any; onmessage: any; onclose: any; onerror: any;
    constructor(url: string) { this.url = url; sockets.push(this); } close() {}
    send(e: unknown) { this.onmessage?.({ data: JSON.stringify(e) }); } }
  let state = empty;
  const feed = connectFeed({ wsUrl: 'ws://x', since: 0, Socket: Fake, delay: () => 5, silenceMs: 60,
    onChange: s => state = s, getBalls: async () => [{ seq: 1, commentary: 'Recovered.' } as any] });
  const seqs = () => state.balls.map(b => b.seq);
  sockets[0].onopen(); sockets[0].send(ball(1)); sockets[0].send(ball(2));
  sockets[0].onclose(); assert.equal(state.status, 'reconnecting');
  await sleep(20);
  assert.match(sockets[1].url, /since=2$/);
  sockets[1].onopen(); [2, 3, 4].forEach(n => sockets[1].send(ball(n)));
  await sleep(5);
  assert.deepEqual(seqs(), [1, 2, 3, 4]);
  assert.equal(state.balls[0].commentary, 'Recovered.');
  sockets[1].send(ball(9)); // gap: reconnect rather than skip
  await sleep(20);
  assert.match(sockets[2].url, /since=4$/);
  await sleep(90); // silent socket
  assert.ok(sockets.length >= 4);
  feed.stop();
});
