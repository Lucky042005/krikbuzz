import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { WebSocket } from 'ws';

const haveRedis = spawnSync('redis-server', ['--version']).status === 0;
test('Redis fan-out across two servers, outage fallback and recovery (real redis-server)', { skip: haveRedis ? false : 'redis-server is not installed', timeout: 90000 }, async () => {
  const url = 'redis://localhost:6391';
  const startRedis = () => spawn('redis-server', ['--port', '6391', '--save', '', '--appendonly', 'no'], { stdio: 'ignore' });
  let redis: ChildProcess = startRedis();
  const env = { ...process.env, JWT_SECRET: 'test-only-secret-0123456789abcdef0123', TICK_MS: '600000', REDIS_URL: url, GROQ_API_KEY: '' };
  const servers = [4116, 4117].map(p => spawn('node', ['--experimental-strip-types', 'server.ts'], { stdio: 'ignore', env: { ...env, PORT: String(p) } }));
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const call = async (port: number, path: string, body?: unknown, token?: string) => {
    const r = await fetch(`http://localhost:${port}${path}`, { method: body ? 'POST' : 'GET', headers: token ? { authorization: `Bearer ${token}` } : {}, body: body ? JSON.stringify(body) : undefined });
    return { code: r.status, data: await r.json() as any };
  };
  const bus = async (port: number, token: string) => (await call(port, '/api/admin/overview', undefined, token)).data.bus;
  const until = async (fn: () => Promise<boolean>, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await fn()) return true; await sleep(250); } return false; };
  let ws: WebSocket | undefined;
  try {
    for (const p of [4116, 4117]) for (let i = 0; i < 300; i++) { try { await fetch(`http://localhost:${p}/api/health`); break; } catch { await sleep(100); } }
    const fan = (await call(4116, '/api/auth/signup', { name: 'f', email: `f${Date.now()}@rd.test`, password: 'password123' })).data;
    const boss = (await call(4116, '/api/auth/signup', { name: 'b', email: `b${Date.now()}@rd.test`, password: 'password123' })).data;
    await pool.query(`UPDATE users SET role='ADMIN' WHERE id=$1`, [boss.user.id]);
    assert.ok(await until(async () => (await bus(4116, boss.token)).mode === 'redis'), 'server A connects to Redis');

    const seen: any[] = [];
    const since = (await pool.query(`SELECT seq FROM matches WHERE id='demo'`)).rows[0].seq;
    ws = new WebSocket(`ws://localhost:4117/ws?matchId=demo&since=${since}`);
    ws.on('message', m => seen.push(JSON.parse(String(m))));
    await new Promise(r => ws!.once('open', r));
    const heard = (text: string) => until(async () => seen.some(e => e.type === 'chat' && e.data.text === text), 6000);

    assert.equal((await call(4116, '/api/matches/demo/chat', { text: 'What a fantastic six!' }, fan.token)).code, 201);
    assert.ok(await heard('What a fantastic six!'), 'chat sent via A reaches a fan on B');
    const before = await bus(4116, boss.token); assert.ok(before.viaRedis > 0);

    const seq0 = (await call(4116, '/api/matches/demo/simulate', {}, boss.token)).data.ball.seq;
    assert.ok(await until(async () => seen.some(e => e.type === 'ball' && e.seq === seq0), 6000), 'ball made on A reaches a fan on B');

    redis.kill(); await sleep(500);
    assert.ok(await until(async () => (await bus(4116, boss.token)).mode === 'postgres'), 'A notices the outage');
    await call(4116, '/api/matches/demo/chat', { text: 'Great shot' }, fan.token);
    assert.ok(await heard('Great shot'), 'chat still delivered through PostgreSQL while Redis is down');
    const seq1 = (await call(4116, '/api/matches/demo/simulate', {}, boss.token)).data.ball.seq;
    assert.ok(await until(async () => seen.some(e => e.type === 'ball' && e.seq === seq1), 6000), 'balls still delivered during the outage');
    assert.ok((await bus(4116, boss.token)).viaPostgres > 0);

    redis = startRedis();
    assert.ok(await until(async () => (await bus(4116, boss.token)).mode === 'redis', 30000), 'A reconnects to Redis');
    const viaRedis = (await bus(4116, boss.token)).viaRedis;
    await sleep(1500);
    await call(4116, '/api/matches/demo/chat', { text: 'Well played' }, fan.token);
    assert.ok(await heard('Well played'), 'delivery resumes after recovery');
    assert.ok((await bus(4116, boss.token)).viaRedis > viaRedis);
    const balls = seen.filter(e => e.type === 'ball').map(e => e.seq);
    assert.equal(new Set(balls).size, balls.length, 'no duplicate balls');
  } finally {
    ws?.close(); servers.forEach(s => s.kill()); redis.kill();
    await pool.query(`DELETE FROM users WHERE email LIKE '%@rd.test'`); await pool.query('DELETE FROM rate_limits'); await pool.end();
  }
});
