import type pg from 'pg';
import { emit } from './bus.ts';
import { HttpError } from './auth.ts';
import { moderate } from './moderation.ts';

export const schema = `
CREATE TABLE IF NOT EXISTS chat_messages(id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  match_id text NOT NULL REFERENCES matches ON DELETE CASCADE, text text NOT NULL, moderation_status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS chat_by_match ON chat_messages(match_id, id DESC);
CREATE TABLE IF NOT EXISTS chat_attempts(user_id int NOT NULL REFERENCES users ON DELETE CASCADE, text text NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX IF NOT EXISTS chat_attempts_user ON chat_attempts(user_id, at);`;
const SELECT = `SELECT c.id, c.match_id AS "matchId", u.name, c.text, c.moderation_status AS moderation, c.created_at AS "createdAt"
  FROM chat_messages c JOIN users u ON u.id=c.user_id`;
export const history = async (pool: pg.Pool, id: string) =>
  (await pool.query(`${SELECT} WHERE c.match_id=$1 ORDER BY c.id DESC LIMIT 50`, [id])).rows.reverse();
export const message = async (pool: pg.Pool, id: string) => (await pool.query(`${SELECT} WHERE c.id=$1`, [id])).rows[0];

// Per-user lock makes the limit hold across concurrent requests and instances.
async function admit(pool: pg.Pool, userId: number, text: string) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(7, $1)', [userId]);
    const r = (await db.query(`SELECT count(*) FILTER (WHERE at > clock_timestamp()-interval '10 seconds')::int recent,
      count(*) FILTER (WHERE text=$2)::int same FROM chat_attempts
      WHERE user_id=$1 AND at > clock_timestamp()-interval '30 seconds'`, [userId, text])).rows[0];
    if (r.recent >= 5) throw Object.assign(new HttpError(429, 'Slow down: 5 messages per 10 seconds'), { retryAfter: 10 });
    await db.query('INSERT INTO chat_attempts(user_id,text) VALUES($1,$2)', [userId, text]);
    await db.query('COMMIT');
    if (r.same) throw new HttpError(422, 'You already sent that message');
  } catch (e) { await db.query('ROLLBACK'); throw e; }
  finally { db.release(); }
}

export async function post(pool: pg.Pool, matchId: string, userId: number, raw: unknown) {
  if (typeof raw !== 'string') throw new HttpError(400, 'Text is required');
  const text = raw.normalize('NFKC').replace(/[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, ' ').trim();
  if (!text || text.length > 280) throw new HttpError(400, 'Message must be 1 to 280 characters');
  if (!(await pool.query('SELECT 1 FROM matches WHERE id=$1', [matchId])).rowCount) throw new HttpError(404, 'No match');
  await admit(pool, userId, text);
  const verdict = await moderate(text);
  if (verdict.startsWith('BLOCKED')) await pool.query('INSERT INTO moderation_log(user_id,text,verdict) VALUES($1,$2,$3)', [userId, text, verdict]);
  if (verdict === 'BLOCKED') throw new HttpError(422, 'Message rejected by moderation');
  if (verdict === 'BLOCKED_FALLBACK') throw new HttpError(422, 'Message rejected by the basic filter (AI moderation is offline). Please keep it friendly and cricket-focused.');
  const { id } = (await pool.query(`INSERT INTO chat_messages(user_id,match_id,text,moderation_status) VALUES($1,$2,$3,$4) RETURNING id`,
    [userId, matchId, text, verdict])).rows[0];
  await emit(pool, 'chat', String(id));
  return message(pool, id);
}
