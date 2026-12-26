import { Redis } from 'ioredis';
import type pg from 'pg';

// Live events travel over Redis when it is connected and over PostgreSQL NOTIFY otherwise.
// PostgreSQL stays the source of truth: clients always catch up from the database by sequence number,
// so a lost or duplicated Redis message never loses or repeats a ball.
export const busStats = { redis: 0, postgres: 0, connected: false, configured: false };
export const CHANNELS = ['ball', 'chat', 'leaderboard', 'commentary', 'wicket'];
type Db = pg.Pool | pg.PoolClient;
let pub: Redis | undefined;
const queued = new WeakMap<object, [string, string][]>();

export function startBus(url: string | undefined, handle: (channel: string, payload: string) => void) {
  if (!url) return;
  busStats.configured = true;
  const retryStrategy = (n: number) => Math.min(n * 200, 5000);
  let lastError = '';
  const note = (e: Error) => { if (e.message !== lastError) console.error(`Redis: ${e.message.replace(url, '[redis url]')}`); lastError = e.message; };
  pub = new Redis(url, { retryStrategy, enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  const sub = new Redis(url, { retryStrategy });
  pub.on('ready', () => { busStats.connected = true; lastError = ''; console.error('Redis: connected'); });
  pub.on('close', () => { busStats.connected = false; });
  pub.on('error', note); sub.on('error', note);
  sub.on('message', handle);
  sub.subscribe(...CHANNELS).catch(note);
}

// Inside a transaction the event waits for COMMIT, so nobody hears about uncommitted data.
export async function emit(db: Db, channel: string, payload: string) {
  if (pub && busStats.connected) {
    if ('release' in db) { queued.set(db, [...(queued.get(db) ?? []), [channel, payload]]); return; }
    try { await pub.publish(channel, payload); busStats.redis++; return; } catch { /* fall through */ }
  }
  busStats.postgres++;
  await db.query('SELECT pg_notify($1,$2)', [channel, payload]);
}
export async function flushEvents(db: pg.PoolClient) {
  const events = queued.get(db) ?? []; queued.delete(db);
  for (const [channel, payload] of events) {
    try { await pub!.publish(channel, payload); busStats.redis++; }
    catch { busStats.postgres++; await db.query('SELECT pg_notify($1,$2)', [channel, payload]); }
  }
}
export const discardEvents = (db: pg.PoolClient) => void queued.delete(db);
