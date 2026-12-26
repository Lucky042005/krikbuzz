import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import webpush from 'web-push';

process.env.JWT_SECRET = 'test-only-secret-0123456789abcdef0123';
const { recordBall } = await import('./match.ts');
const { start } = await import('./engine.ts');

test('wicket pushes: one per subscription across two servers, validated and removable', { timeout: 60000 }, async () => {
  const dir = mkdtempSync(`${tmpdir()}/push-`);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`], { stdio: 'ignore' });
  const received: string[] = [];
  const pushService = https.createServer({ key: readFileSync(`${dir}/k.pem`), cert: readFileSync(`${dir}/c.pem`) }, (req, res) => {
    req.resume(); req.on('end', () => { received.push(req.url!); res.statusCode = req.url!.includes('gone') ? 410 : 201; res.end(); });
  });
  await new Promise<void>(r => pushService.listen(4443, r));
  const vapid = webpush.generateVAPIDKeys();
  const env = { ...process.env, TICK_MS: '600000', NODE_TLS_REJECT_UNAUTHORIZED: '0', PUSH_ALLOWED_HOSTS: 'localhost',
    VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey };
  const servers = [4114, 4115].map(p => spawn('node', ['--experimental-strip-types', 'server.ts'], { stdio: 'ignore', env: { ...env, PORT: String(p) } }));
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const id = `push-${Date.now()}`;
  const call = async (path: string, body?: unknown, token?: string) => {
    const r = await fetch(`http://localhost:4114${path}`, { method: body ? 'POST' : 'GET', headers: token ? { authorization: `Bearer ${token}` } : {}, body: body ? JSON.stringify(body) : undefined });
    return { code: r.status, data: await r.json() as any };
  };
  const sub = (name: string) => { const k = crypto.createECDH('prime256v1'); k.generateKeys();
    return { endpoint: `https://localhost:4443/push/${name}`, keys: { p256dh: k.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } }; };
  try {
    for (const p of [4114, 4115]) for (let i = 0; i < 300; i++) { try { await fetch(`http://localhost:${p}/api/health`); break; } catch { await sleep(100); } }
    const signup = async (n: string) => (await call('/api/auth/signup', { name: n, email: `${n}${Date.now()}@pn.test`, password: 'password123' })).data;
    const [a, b, c] = [await signup('a'), await signup('b'), await signup('c')];
    assert.equal((await call('/api/notifications/public-key')).data.key, vapid.publicKey);
    assert.equal((await call('/api/notifications/subscribe', { subscription: sub('x') })).code, 401);
    assert.equal((await call('/api/notifications/subscribe', { subscription: { ...sub('x'), endpoint: 'https://internal.example/x' } }, a.token)).code, 400);
    assert.equal((await call('/api/notifications/subscribe', { subscription: { ...sub('x'), endpoint: 'http://localhost:4443/x' } }, a.token)).code, 400);
    for (const [u, n] of [[a, 'a'], [b, 'b'], [c, 'c-gone']] as const) assert.equal((await call('/api/notifications/subscribe', { subscription: sub(n) }, u.token)).code, 201);

    await pool.query(`INSERT INTO matches(id,seq,state,team_a,team_b) VALUES($1,0,$2,'mm','ds')`, [id, start()]);
    const roll = (a: number, b = 0) => { let i = 0; return () => [a, b][i++] ?? 0; };
    await recordBall(pool, id, roll(0.5, 0.35)); // single: no notification
    await sleep(800); assert.equal(received.length, 0);
    await recordBall(pool, id, roll(0.99));      // wicket
    await sleep(2500);
    assert.deepEqual(received.sort(), ['/push/a', '/push/b', '/push/c-gone']);
    const mine = (await call('/api/notifications', undefined, a.token)).data.notifications;
    assert.equal(mine.length, 1);
    assert.match(mine[0].message, /^WICKET! .* b .* · Mumbai Mavericks 1\/1 \(0\.2 ov\) · Mumbai Mavericks v Delhi Strikers$/);

    await call('/api/notifications/unsubscribe', { endpoint: sub('b').endpoint }, b.token);
    received.length = 0;
    await recordBall(pool, id, roll(0.99)); await sleep(2500);
    assert.deepEqual(received, ['/push/a']); // b left, c-gone was removed after the 410
  } finally {
    servers.forEach(s => s.kill()); pushService.close();
    await pool.query(`DELETE FROM users WHERE email LIKE '%@pn.test'`);
    await pool.query('DELETE FROM balls WHERE match_id=$1', [id]); await pool.query('DELETE FROM push_claims WHERE match_id=$1', [id]);
    await pool.query('DELETE FROM notifications WHERE match_id=$1', [id]); await pool.query('DELETE FROM matches WHERE id=$1', [id]); await pool.end();
  }
});

test('without VAPID environment variables, one key pair is created, stored and shared by all servers', { timeout: 40000 }, async () => {
  const env = { ...process.env, TICK_MS: '600000' } as Record<string, string | undefined>;
  delete env.VAPID_PUBLIC_KEY; delete env.VAPID_PRIVATE_KEY;
  const servers = [4118, 4119].map(p => spawn('node', ['--experimental-strip-types', 'server.ts'], { stdio: 'ignore', env: { ...env, PORT: String(p) } }));
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    for (const p of [4118, 4119]) for (let i = 0; i < 300; i++) { try { await fetch(`http://localhost:${p}/api/health`); break; } catch { await sleep(100); } }
    const keys = await Promise.all([4118, 4119].map(async p => (await (await fetch(`http://localhost:${p}/api/notifications/public-key`)).json() as any).key));
    const stored = (await pool.query(`SELECT value FROM settings WHERE key='vapid'`)).rows[0].value;
    assert.equal(keys[0], stored.publicKey); assert.equal(keys[1], stored.publicKey);
    assert.ok(stored.publicKey.length > 60);
  } finally { servers.forEach(s => s.kill()); await pool.end(); }
});
