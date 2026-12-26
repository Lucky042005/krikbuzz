import webpush from 'web-push';
import type pg from 'pg';
import { HttpError } from './auth.ts';
import { overs } from './engine.ts';

export const schema = `
CREATE TABLE IF NOT EXISTS push_subscriptions(id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  endpoint text UNIQUE NOT NULL, p256dh text NOT NULL, auth text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS notifications(id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  match_id text NOT NULL, type text NOT NULL, message text NOT NULL, is_read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS push_claims(match_id text, seq int, PRIMARY KEY(match_id, seq));`;

let keys: { publicKey: string; privateKey: string } | null = null;
export let keySource: 'environment' | 'database' | 'none' = 'none';
// VAPID keys: use the environment if set; otherwise create a pair once and keep it in the database so every server shares it.
// For production, set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY yourself so the private key stays out of database backups.
export async function initKeys(pool: pg.Pool) {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY }; keySource = 'environment'; return;
  }
  const db = await pool.connect();
  try {
    await db.query('SELECT pg_advisory_lock(98)');
    let v = (await db.query(`SELECT value FROM settings WHERE key='vapid'`)).rows[0]?.value;
    if (!v) { v = webpush.generateVAPIDKeys(); await db.query(`INSERT INTO settings VALUES('vapid',$1)`, [JSON.stringify(v)]); }
    keys = v; keySource = 'database';
  } finally { await db.query('SELECT pg_advisory_unlock(98)'); db.release(); }
}
export const publicKey = () => keys?.publicKey ?? null;
const ready = () => !!keys;
const subject = () => process.env.VAPID_SUBJECT ?? 'mailto:admin@example.com';
// The server posts to whatever endpoint a subscriber gives, so only real push services are accepted.
const hosts = () => (process.env.PUSH_ALLOWED_HOSTS ?? 'fcm.googleapis.com,updates.push.services.mozilla.com,web.push.apple.com,notify.windows.com').split(',');
const allowed = (h: string) => hosts().some(x => h === x || h.endsWith(`.${x}`));

export async function subscribe(pool: pg.Pool, userId: number, b: any) {
  const s = b.subscription;
  let url: URL | undefined;
  try { url = new URL(s?.endpoint); } catch {}
  if (!url || url.protocol !== 'https:' || s.endpoint.length > 2000 || !allowed(url.hostname) || typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string')
    throw new HttpError(400, 'Invalid push subscription');
  await pool.query(`INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth) VALUES($1,$2,$3,$4)
    ON CONFLICT (endpoint) DO UPDATE SET user_id=$1, p256dh=$3, auth=$4`, [userId, s.endpoint, s.keys.p256dh, s.keys.auth]);
  return { subscribed: true };
}
export const unsubscribe = (pool: pg.Pool, userId: number, endpoint: unknown) =>
  pool.query('DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2', [userId, endpoint]);
export const list = async (pool: pg.Pool, userId: number) => (await pool.query(
  `SELECT id, match_id AS "matchId", type, message, is_read AS "isRead", created_at AS "createdAt" FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 50`, [userId])).rows;

// Every instance hears the wicket; the claim row lets exactly one of them send.
export async function sendWicket(pool: pg.Pool, matchId: string, seq: number) {
  if (!ready()) return;
  if (!(await pool.query('INSERT INTO push_claims VALUES($1,$2) ON CONFLICT DO NOTHING', [matchId, seq])).rowCount) return;
  const ball = (await pool.query('SELECT data FROM balls WHERE match_id=$1 AND seq=$2', [matchId, seq])).rows[0]?.data;
  if (!ball?.isWicket) return;
  const t = (await pool.query(`SELECT i.runs, i.wickets, i.legal, bt.name bat, a.name a, b.name b FROM innings i JOIN matches m ON m.id=i.match_id
    LEFT JOIN teams a ON a.id=m.team_a LEFT JOIN teams b ON b.id=m.team_b LEFT JOIN teams bt ON bt.id=i.batting_team
    WHERE i.match_id=$1 AND i.innings=$2`, [matchId, ball.innings])).rows[0];
  const body = `${ball.dismissed ?? 'A batter'} b ${ball.bowlerName ?? 'the bowler'}` +
    (t ? ` · ${t.bat ?? 'Batting side'} ${t.runs}/${t.wickets} (${overs(t.legal)} ov)` : '') + (t?.a ? ` · ${t.a} v ${t.b}` : '');
  const subs = (await pool.query('SELECT user_id, endpoint, p256dh, auth FROM push_subscriptions')).rows;
  await pool.query(`INSERT INTO notifications(user_id,match_id,type,message) SELECT DISTINCT user_id,$1,'WICKET',$2 FROM push_subscriptions`, [matchId, `WICKET! ${body}`]);
  webpush.setVapidDetails(subject(), keys!.publicKey, keys!.privateKey);
  const payload = JSON.stringify({ title: 'WICKET!', body, tag: `wicket-${matchId}-${seq}`, url: '/' });
  await Promise.allSettled(subs.map(async s => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60, timeout: 5000 }); }
    catch (e: any) {
      if (e.statusCode === 404 || e.statusCode === 410) await pool.query('DELETE FROM push_subscriptions WHERE endpoint=$1', [s.endpoint]);
      else console.error('Push failed:', e.statusCode ?? e.message);
    }
  }));
}
