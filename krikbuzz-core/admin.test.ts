import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { WebSocket } from 'ws';

test('admin access, simulator control, monitoring and signup limit', { timeout: 40000 }, async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const server = spawn('node', ['--experimental-strip-types', 'server.ts'], { stdio: 'ignore', env: { ...process.env, PORT: '4113', TICK_MS: '200',
    SIGNUP_LIMIT: '2', JWT_SECRET: 'test-only-secret-0123456789abcdef0123', GROQ_API_KEY: 'canary-key-must-never-appear', GROQ_BASE_URL: 'http://localhost:1' } });
  const call = async (path: string, body?: unknown, token?: string) => {
    const r = await fetch(`http://localhost:4113${path}`, { method: body ? 'POST' : 'GET',
      headers: token ? { authorization: `Bearer ${token}` } : {}, body: body ? JSON.stringify(body) : undefined });
    return { code: r.status, data: await r.json() as any };
  };
  const seq = async () => (await pool.query(`SELECT seq FROM matches WHERE id='demo'`)).rows[0].seq;
  let ws: WebSocket | undefined;
  try {
    for (let i = 0; i < 300; i++) { try { await call('/api/health'); break; } catch { await sleep(100); } }
    await pool.query('DELETE FROM rate_limits');
    const signup = (n: number) => call('/api/auth/signup', { name: `u${n}`, email: `u${n}-${Date.now()}@ad.test`, password: 'password123' });
    const fan = (await signup(1)).data, boss = (await signup(2)).data;
    assert.equal((await signup(3)).code, 429);
    await pool.query(`UPDATE users SET role='ADMIN' WHERE id=$1`, [boss.user.id]);

    assert.equal((await call('/api/admin/overview')).code, 401);
    assert.equal((await call('/api/admin/overview', undefined, fan.token)).code, 403);
    assert.equal((await call('/api/admin/simulator', { running: false }, fan.token)).code, 403);

    assert.equal((await call('/api/admin/simulator', { running: false }, boss.token)).code, 200);
    await sleep(500);
    const stopped = await seq(); await sleep(1000);
    assert.equal(await seq(), stopped);
    await call('/api/admin/simulator', { running: true }, boss.token); await sleep(1000);
    assert.ok(await seq() > stopped);

    ws = new WebSocket('ws://localhost:4113/ws?matchId=demo&since=2000000000');
    await new Promise(r => ws!.once('open', r));
    await call('/api/matches/demo/chat', { text: 'you idiot' }, fan.token);
    await call('/api/matches/demo/chat', { text: 'some unusual words' }, fan.token); // AI unreachable, so an error is logged
    await sleep(300);
    const o = (await call('/api/admin/overview', undefined, boss.token)).data;
    assert.ok(o.connections >= 1 && o.simulatorRunning);
    assert.equal(o.ai.configured, true);
    assert.ok(!JSON.stringify(o).includes('canary-key-must-never-appear'), 'AI status must not expose the key');
    assert.ok(o.blocked.some((b: any) => b.text === 'you idiot'));
    assert.ok(o.errors.some((e: any) => e.message.includes('Groq:')));
  } finally {
    ws?.close(); server.kill();
    await pool.query(`DELETE FROM settings WHERE key='simulator'`); await pool.query(`DELETE FROM users WHERE email LIKE '%@ad.test'`);
    await pool.query('DELETE FROM rate_limits'); await pool.end();
  }
});
