import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

test('signup, login, roles, simulate, logout', { timeout: 30000 }, async () => {
  const id = Date.now(), env = { ...process.env, JWT_SECRET: 'test-only-secret-0123456789abcdef0123', PORT: '4103', TICK_MS: '600000',
    ADMIN_EMAIL: `admin${id}@example.com`, ADMIN_PASSWORD: `pw-${id}` };
  const server = spawn('node', ['--experimental-strip-types', 'server.ts'], { env, stdio: 'ignore' });
  const call = async (path: string, body?: unknown, token?: string) => {
    const r = await fetch(`http://localhost:4103${path}`, { method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {}, body: typeof body === 'string' ? body : JSON.stringify(body ?? {}) });
    return { code: r.status, data: await r.json() as any };
  };
  try {
    for (let i = 0; i < 300; i++) { try { await fetch('http://localhost:4103/api/health'); break; } catch { await sleep(100); } }
    const fan = { email: `fan${id}@example.com`, password: 'password123', name: 'Fan', role: 'ADMIN' };
    const signup = await call('/api/auth/signup', fan);
    assert.equal(signup.code, 201);
    assert.equal(signup.data.user.role, 'FAN');
    assert.equal((await call('/api/auth/signup', fan)).code, 409);
    assert.equal((await call('/api/auth/signup', '{bad')).code, 400);
    assert.equal((await call('/api/auth/login', { ...fan, password: 'wrongpassword' })).code, 401);
    const { token } = (await call('/api/auth/login', fan)).data;

    const sim = '/api/matches/demo/simulate';
    assert.equal((await call(sim)).code, 401);
    assert.equal((await call(sim, {}, token + 'x')).code, 401);
    assert.equal((await call(sim, {}, token)).code, 403);

    execFileSync('node', ['--experimental-strip-types', 'create-admin.ts'], { env });
    const admin = (await call('/api/auth/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).data.token;
    const balls = await Promise.all(Array.from({ length: 10 }, () => call(sim, {}, admin)));
    assert.ok(balls.every(b => b.code === 200));
    assert.equal(new Set(balls.map(b => b.data.ball.seq)).size, 10);

    assert.equal((await call('/api/auth/logout', {}, token)).code, 200);
    assert.equal((await call(sim, {}, token)).code, 401);
  } finally { server.kill(); }
});
