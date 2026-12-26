import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';

test('forged address headers cannot reset the login limit; CORS allows only the web app', { timeout: 40000 }, async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const env = { ...process.env, JWT_SECRET: 'test-only-secret-0123456789abcdef0123', TICK_MS: '600000', WEB_ORIGIN: 'http://web.test' };
  const boot = async (port: number, TRUST_PROXY: string) => {
    const p = spawn('node', ['--experimental-strip-types', 'server.ts'], { stdio: 'ignore', env: { ...env, PORT: String(port), TRUST_PROXY } });
    for (let i = 0; i < 300; i++) { try { await fetch(`http://localhost:${port}/api/health`); break; } catch { await sleep(100); } }
    return p;
  };
  const servers = [await boot(4111, ''), await boot(4112, '1')];
  const login = async (port: number, forwarded: string, email: string) => (await fetch(`http://localhost:${port}/api/auth/login`, { method: 'POST',
    headers: { 'x-forwarded-for': forwarded }, body: JSON.stringify({ email, password: 'wrongpassword' }) })).status;
  try {
    await pool.query('DELETE FROM rate_limits');
    // Direct connections: the header is ignored.
    for (let i = 0; i < 5; i++) assert.equal(await login(4111, `10.0.0.${i}`, 'a@sec.test'), 401);
    assert.equal(await login(4111, '10.0.0.99', 'a@sec.test'), 429);
    // One trusted proxy: only the entry it appended counts.
    for (let i = 0; i < 5; i++) assert.equal(await login(4112, `10.0.1.${i}, 203.0.113.7`, 'b@sec.test'), 401);
    assert.equal(await login(4112, '10.0.1.99, 203.0.113.7', 'b@sec.test'), 429);
    assert.equal(await login(4112, '203.0.113.8', 'b@sec.test'), 401);

    const allowed = async (origin: string) => (await fetch('http://localhost:4111/api/health', { headers: { origin } })).headers.get('access-control-allow-origin');
    assert.equal(await allowed('http://web.test'), 'http://web.test');
    assert.equal(await allowed('http://evil.test'), null);
    const pre = await fetch('http://localhost:4111/api/auth/login', { method: 'OPTIONS', headers: { origin: 'http://web.test' } });
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get('access-control-allow-headers')!, /authorization/);
  } finally { servers.forEach(s => s.kill()); await pool.query('DELETE FROM rate_limits'); await pool.end(); }
});
