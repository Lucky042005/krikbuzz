import type { IncomingMessage } from 'node:http';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import type pg from 'pg';
import 'dotenv/config';

const secret = process.env.JWT_SECRET ?? '';
if (secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
export class HttpError extends Error { code: number; retryAfter?: number; constructor(code: number, msg: string) { super(msg); this.code = code; } }

export const schema = `CREATE TABLE IF NOT EXISTS users(id serial PRIMARY KEY, name text NOT NULL,
  email text UNIQUE NOT NULL, password_hash text NOT NULL, role text NOT NULL DEFAULT 'FAN' CHECK (role IN ('FAN','ADMIN')),
  token_version int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS rate_limits(key text PRIMARY KEY, hits int NOT NULL, reset_at timestamptz NOT NULL);`;

export async function body(req: IncomingMessage) {
  let raw = '';
  for await (const chunk of req) if ((raw += chunk).length > 10_000) throw new HttpError(413, 'Body too large');
  try { return Object(JSON.parse(raw)); } catch { throw new HttpError(400, 'Invalid JSON'); }
}

export function credentials(b: any) {
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new HttpError(400, 'Invalid email');
  if (password.length < 8 || Buffer.byteLength(password) > 72) throw new HttpError(400, 'Password must be 8 to 72 bytes');
  return { email, password };
}

const session = (u: any) => ({
  token: jwt.sign({ sub: String(u.id), v: u.token_version }, secret, { expiresIn: '1h' }),
  user: { id: u.id, name: u.name, email: u.email, role: u.role },
});

// The role and token version come from the database, never from the client.
export async function authenticate(db: pg.Pool, req: IncomingMessage) {
  let claims: any;
  try { claims = jwt.verify(req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? '', secret, { algorithms: ['HS256'] }); }
  catch { throw new HttpError(401, 'Unauthorized'); }
  const u = (await db.query('SELECT * FROM users WHERE id=$1 AND token_version=$2', [claims.sub, claims.v])).rows[0];
  if (!u) throw new HttpError(401, 'Unauthorized');
  return u;
}

// Shared by all instances. 15-minute windows.
export async function limit(db: pg.Pool, key: string, max: number) {
  const r = (await db.query(`INSERT INTO rate_limits AS r VALUES($1,1,now()+interval '15 minutes') ON CONFLICT (key) DO UPDATE SET
    hits = CASE WHEN r.reset_at < now() THEN 1 ELSE r.hits+1 END,
    reset_at = CASE WHEN r.reset_at < now() THEN excluded.reset_at ELSE r.reset_at END
    RETURNING hits, ceil(extract(epoch FROM reset_at-now()))::int AS wait`, [key])).rows[0];
  if (r.hits > max) throw Object.assign(new HttpError(429, 'Too many attempts'), { retryAfter: r.wait });
}

const dummy = bcrypt.hashSync('not-a-real-password', 12);
export async function authRoute(db: pg.Pool, path: string, req: IncomingMessage): Promise<[number, unknown]> {
  if (path === '/api/auth/logout') {
    const u = await authenticate(db, req);
    await db.query('UPDATE users SET token_version=token_version+1 WHERE id=$1', [u.id]);
    return [200, { status: 'ok' }];
  }
  const b = await body(req);
  const { email, password } = credentials(b);
  const ip = (process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim()) || req.socket.remoteAddress;
  if (path === '/api/auth/signup') {
    await limit(db, `signup:${ip}`, Number(process.env.SIGNUP_LIMIT ?? 20));
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name || name.length > 50) throw new HttpError(400, 'Name must be 1 to 50 characters');
    const r = await db.query('INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING *',
      [name, email, await bcrypt.hash(password, 12)]);
    if (!r.rowCount) throw new HttpError(409, 'Email already registered');
    return [201, session(r.rows[0])];
  }
  await limit(db, `ip:${ip}`, 30);
  await limit(db, `login:${ip}:${email}`, 5);
  const u = (await db.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
  if (!(await bcrypt.compare(password, u?.password_hash ?? dummy)) || !u) throw new HttpError(401, 'Wrong email or password');
  await db.query('DELETE FROM rate_limits WHERE key=$1', [`login:${ip}:${email}`]);
  return [200, session(u)];
}
