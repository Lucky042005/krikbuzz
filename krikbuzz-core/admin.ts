import { randomUUID } from 'node:crypto';
import { format } from 'node:util';
import type pg from 'pg';

import { busStats } from './bus.ts';
import { aiStatus, model } from './ai.ts';

export const schema = `
CREATE TABLE IF NOT EXISTS settings(key text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS instances(id text PRIMARY KEY, connections int NOT NULL, seen_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS server_errors(id serial PRIMARY KEY, message text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS moderation_log(id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  text text NOT NULL, verdict text NOT NULL, at timestamptz NOT NULL DEFAULT now());`;

// Keep the last 100 logged errors where an admin can see them.
export function recordErrors(pool: pg.Pool) {
  const log = console.error;
  console.error = (...args: unknown[]) => {
    log(...args);
    pool.query(`WITH old AS (DELETE FROM server_errors WHERE id <= (SELECT max(id)-99 FROM server_errors))
      INSERT INTO server_errors(message) VALUES($1)`, [format(...args).slice(0, 200)]).catch(e => log(e.message));
  };
}

const me = randomUUID();
export const heartbeat = (pool: pg.Pool, connections: number) => pool.query(
  `INSERT INTO instances VALUES($1,$2,now()) ON CONFLICT (id) DO UPDATE SET connections=$2, seen_at=now()`, [me, connections]);
// Stopping is temporary: the public match resumes by itself after `minutes`, even if an admin forgets.
const setting = async (pool: pg.Pool) => (await pool.query(`SELECT value FROM settings WHERE key='simulator'`)).rows[0]?.value;
export const resumesAt = async (pool: pg.Pool): Promise<string | null> => {
  const v = await setting(pool);
  return v && v.on === false && new Date(v.until) > new Date() ? v.until : null;
};
export const running = async (pool: pg.Pool) => !(await resumesAt(pool));
export const setRunning = (pool: pg.Pool, on: boolean, minutes = 10) => pool.query(
  `INSERT INTO settings VALUES('simulator',$1) ON CONFLICT (key) DO UPDATE SET value=$1`,
  [JSON.stringify(on ? { on: true } : { on: false, until: new Date(Date.now() + minutes * 60000).toISOString() })]);

export async function overview(pool: pg.Pool) {
  const q = async (sql: string) => (await pool.query(sql)).rows;
  const [totals] = await q(`SELECT (SELECT count(*) FROM users)::int users, (SELECT count(*) FROM balls)::int balls,
    (SELECT count(*) FROM predictions)::int predictions, (SELECT count(*) FROM chat_messages)::int "chatMessages",
    (SELECT count(*) FROM moderation_log)::int blocked`);
  return {
    health: 'ok', bus: { mode: busStats.connected ? 'redis' : 'postgres', configured: busStats.configured, viaRedis: busStats.redis, viaPostgres: busStats.postgres }, ai: { configured: !!process.env.GROQ_API_KEY, model: model(), ...aiStatus }, simulatorRunning: await running(pool), simulatorResumesAt: await resumesAt(pool), totals,
    connections: (await q(`SELECT coalesce(sum(connections),0)::int n FROM instances WHERE seen_at > now()-interval '15 seconds'`))[0].n,
    matches: await q(`SELECT id, status, seq AS "lastSeq", (state->>'innings')::int AS innings FROM matches WHERE status='LIVE' LIMIT 20`),
    errors: await q('SELECT message, at FROM server_errors ORDER BY id DESC LIMIT 10'),
    blocked: await q(`SELECT u.name, m.text, m.verdict, m.at FROM moderation_log m JOIN users u ON u.id=m.user_id ORDER BY m.id DESC LIMIT 10`),
  };
}
