import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { WebSocket } from 'ws';
import { nextBall, scorecard, start, overs } from './engine.ts';

test('legal balls, overs and run rate', () => {
  assert.equal(overs(7), '1.1');
  const wide = nextBall(start(), () => 0.01);
  assert.equal(wide.state.legal, 0);
  assert.equal(scorecard([wide.ball]).total, 1);
});

process.env.JWT_SECRET = 'test-only-secret-0123456789abcdef0123';
const boot = async (port: number) => {
  const p = spawn('node', ['--experimental-strip-types', 'server.ts'],
    { env: { ...process.env, PORT: String(port), TICK_MS: '300' }, stdio: 'inherit' });
  for (let i = 0; i < 50; i++) { try { await fetch(`http://localhost:${port}/api/health`); return p; } catch { await sleep(100); } }
  throw new Error('server did not start');
};
const connect = (port: number, since: number) => {
  const got: number[] = [], lag: number[] = [];
  const ws = new WebSocket(`ws://localhost:${port}/ws?matchId=demo&since=${since}`);
  ws.on('message', m => { const e = JSON.parse(String(m)); if (e.type !== 'ball') return; got.push(e.seq); lag.push(Date.now()); });
  return { ws, got, lag };
};
const contiguous = (a: number[], from: number) => a.forEach((s, i) => assert.equal(s, from + i + 1));

test('50 clients, two instances, reconnect, restart', { timeout: 60000 }, async () => {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  let a = await boot(4101); const b = await boot(4102);
  try {
    const cs = Array.from({ length: 50 }, (_, i) => connect(i % 2 ? 4101 : 4102, 0));
    await sleep(2500);
    const last = cs[1].got.at(-1)!;
    cs[1].ws.close();
    await sleep(1500);
    const again = connect(4101, last);
    await sleep(1500);
    const times = new Map((await db.query(`SELECT seq, extract(epoch from created_at)*1000 t FROM balls`)).rows.map(r => [r.seq, Number(r.t)]));
    let worst = 0;
    for (const c of cs.filter((_, i) => i !== 1)) {
      assert.ok(c.got.length > 10);
      contiguous(c.got, 0);
      c.got.slice(-5).forEach((s, i) => worst = Math.max(worst, c.lag.slice(-5)[i] - times.get(s)!));
    }
    assert.ok(again.got.length > 5);
    contiguous(again.got, last);
    console.log(`worst live lag over last 5 balls: ${worst.toFixed(0)} ms`);
    assert.ok(worst < 1000);

    const before = (await db.query('SELECT seq FROM matches')).rows[0].seq;
    a.kill(); b.kill(); await sleep(500);
    a = await boot(4101);
    const after = connect(4101, before);
    await sleep(1500);
    assert.ok(after.got.length > 1);
    contiguous(after.got, before);
  } finally { a.kill(); b.kill(); await db.end(); setTimeout(() => process.exit(process.exitCode), 200); }
});
