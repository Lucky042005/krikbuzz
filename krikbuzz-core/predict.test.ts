import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { WebSocket } from 'ws';

process.env.JWT_SECRET = 'test-only-secret-0123456789abcdef0123';
const { predict, recordBall, scoreOver, leaderboard, openOver } = await import('./match.ts');
const { start } = await import('./engine.ts');
const SINGLE = () => 0.5, DOT = () => 0.1, WIDE = () => 0.01, WICKET = () => 0.99;
const code = (n: number) => (e: any) => e.code === n;

test('predictions, scoring, locking, leaderboard, rate limit', { timeout: 60000 }, async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const run = Date.now(), id = `pt-${run}`;
  const server = spawn('node', ['--experimental-strip-types', 'server.ts'], { stdio: 'inherit', env: { ...process.env, PORT: '4104', TICK_MS: '600000' } });
  let ws: WebSocket | undefined;
  const call = async (path: string, body?: unknown, token?: string) => {
    const r = await fetch(`http://localhost:4104${path}`, { method: body ? 'POST' : 'GET',
      headers: token ? { authorization: `Bearer ${token}` } : {}, body: body ? JSON.stringify(body) : undefined });
    return { code: r.status, retry: r.headers.get('retry-after'), data: await r.json() as any };
  };
  try {
    for (let i = 0; i < 300; i++) { try { await call('/api/health'); break; } catch { await sleep(100); } }
    await pool.query('DELETE FROM rate_limits');
    await pool.query('INSERT INTO matches VALUES($1,0,$2)', [id, start()]);
    const signups = await Promise.all(['a', 'b', 'c'].map(n => call('/api/auth/signup', { name: n, email: `${n}${run}@pt.test`, password: 'password123' })));
    const [a, b, c] = signups.map(s => s.data.user.id);
    const pick = (user: number, over: number, bucket: string, innings = 1) => predict(pool, id, user, { innings, over, bucket });
    const bowl = async (...balls: (() => number)[]) => { for (const x of balls) await recordBall(pool, id, x); };
    const points = async (over: number) => (await pool.query('SELECT p.points FROM predictions p JOIN users u ON u.id=p.user_id WHERE match_id=$1 AND over_no=$2 ORDER BY u.name', [id, over])).rows.map(r => r.points);

    const same = await Promise.allSettled(Array.from({ length: 20 }, () => pick(a, 0, '6-10')));
    assert.equal(same.filter(r => r.status === 'fulfilled').length, 1);
    await assert.rejects(pick(a, 0, '11+'), code(409));
    await assert.rejects(pool.query(`INSERT INTO predictions(user_id,match_id,innings,over_no,bucket) VALUES($1,$2,1,0,'11+')`, [a, id]), code('23505' as any));
    await Promise.all([pick(b, 0, '0-5'), pick(c, 0, '11+')]);
    await assert.rejects(pick(b, 1, '0-5'), code(400));

    await bowl(WIDE);
    await assert.rejects(pick(a, 0, '0-5'), code(409));
    await bowl(SINGLE, SINGLE, SINGLE, SINGLE, SINGLE);
    assert.equal(await scoreOver(pool, id, 1, 0), false);
    assert.deepEqual(await points(0), [null, null, null]);
    await bowl(DOT); // 6 runs including the wide
    assert.deepEqual(await points(0), [10, 3, 3]);

    await Promise.all([pick(a, 1, '0-5'), pick(b, 1, '6-10'), pick(c, 1, '11+')]);
    await bowl(DOT, DOT, DOT, DOT, DOT, DOT);
    assert.deepEqual(await points(1), [10, 3, 0]);
    assert.deepEqual(await Promise.all([scoreOver(pool, id, 1, 0), scoreOver(pool, id, 1, 1)]), [false, false]);
    assert.deepEqual((await leaderboard(pool, id)).map(r => [r.rank, r.name, r.totalPoints, r.correctPredictions, r.accuracy]),
      [[1, 'a', 20, 2, 100], [2, 'b', 6, 0, 0], [3, 'c', 3, 0, 0]]);

    // A submission made while the first ball of the over is being saved must wait, then be refused.
    const sim = await pool.connect();
    await sim.query('BEGIN');
    const m = (await sim.query('SELECT seq FROM matches WHERE id=$1 FOR UPDATE', [id])).rows[0];
    await sim.query('UPDATE matches SET seq=$2 WHERE id=$1', [id, m.seq + 1]);
    await sim.query('INSERT INTO balls(match_id,seq,data) VALUES($1,$2,$3)', [id, m.seq + 1, { innings: 1, over: 2, runs: 0, extras: 1, isLegal: false }]);
    let settled = false;
    const late = pick(a, 2, '0-5').finally(() => settled = true);
    const refused = assert.rejects(late, code(409));
    await sleep(300);
    assert.equal(settled, false);
    await sim.query('COMMIT'); sim.release();
    await refused;

    // All out mid-over: the unfinished over is void and the next innings opens.
    await pool.query('UPDATE matches SET state = state || $2 WHERE id=$1', [id, { wickets: 9 }]);
    await pick(a, 3, '11+');
    await bowl(WICKET);
    assert.equal((await pool.query('SELECT void FROM predictions WHERE match_id=$1 AND over_no=3', [id])).rows[0].void, true);
    assert.deepEqual(await openOver(pool, id), { innings: 2, over: 0 });
    await pick(a, 0, '0-5', 2);

    // HTTP and live leaderboard on the demo match.
    const token = signups[0].data.token;
    assert.equal((await call('/api/matches/demo/predictions', { innings: 1, over: 0, bucket: '0-5' })).code, 401);
    await pool.query(`UPDATE users SET role='ADMIN' WHERE id=$1`, [b]);
    let pushed: any;
    ws = new WebSocket('ws://localhost:4104/ws?matchId=demo&since=2000000000');
    ws.on('message', x => { const e = JSON.parse(String(x)); if (e.type === 'leaderboard') pushed = e; });
    await new Promise(r => ws!.once('open', r));
    let accepted = 0;
    for (let i = 0; i < 60 && !pushed?.data.some((r: any) => r.name === 'a'); i++) {
      const open = (await call('/api/matches/demo/predictions/open')).data;
      if ((await call('/api/matches/demo/predictions', { ...open, bucket: '6-10' }, token)).code === 201) accepted++;
      assert.equal((await call('/api/matches/demo/simulate', {}, signups[1].data.token)).code, 200);
      await sleep(50);
    }
    assert.ok(accepted > 0 && pushed?.data.some((r: any) => r.name === 'a'));
    assert.equal((await call('/api/matches/demo/leaderboard')).code, 200);

    const bad = { email: `c${run}@pt.test`, password: 'wrongpassword' };
    for (let i = 0; i < 5; i++) assert.equal((await call('/api/auth/login', bad)).code, 401);
    const blocked = await call('/api/auth/login', { ...bad, password: 'password123' });
    assert.equal(blocked.code, 429);
    assert.ok(Number(blocked.retry) > 0);
  } finally {
    ws?.close(); server.kill();
    await pool.query(`DELETE FROM users WHERE email LIKE '%@pt.test'`);
    await pool.query('DELETE FROM matches WHERE id=$1', [id]).catch(async () => {
      await pool.query('DELETE FROM balls WHERE match_id=$1', [id]); await pool.query('DELETE FROM matches WHERE id=$1', [id]);
    });
    await pool.query('DELETE FROM rate_limits');
    await pool.end();
  }
});
