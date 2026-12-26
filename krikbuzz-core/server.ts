import http from 'node:http';
import pg from 'pg';
import { WebSocketServer, WebSocket } from 'ws';
import { start } from './engine.ts';
import { schema, authRoute, authenticate, HttpError, body, limit } from './auth.ts';
import * as match from './match.ts';
import * as chat from './chat.ts';
import * as ai from './ai.ts';
import * as data from './data.ts';
import * as admin from './admin.ts';
import * as notify from './notify.ts';
import * as bus from './bus.ts';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
// One instance at a time creates the tables.
const setup = await pool.connect();
await setup.query('SELECT pg_advisory_lock(99)');
await pool.query(`
  CREATE TABLE IF NOT EXISTS matches(id text PRIMARY KEY, seq int NOT NULL, state jsonb NOT NULL);
  CREATE TABLE IF NOT EXISTS balls(match_id text REFERENCES matches, seq int, data jsonb NOT NULL,
    created_at timestamptz DEFAULT now(), PRIMARY KEY(match_id, seq));`);
await pool.query(schema);
await pool.query(match.schema);
await pool.query(chat.schema);
await pool.query(ai.schema);
await pool.query(admin.schema);
await pool.query(notify.schema);
await notify.initKeys(pool);
admin.recordErrors(pool);
await pool.query(`INSERT INTO matches VALUES('demo',0,$1) ON CONFLICT DO NOTHING`, [start()]);
await setup.query('BEGIN');
await data.migrate(setup);
await setup.query('COMMIT');
await setup.query('SELECT pg_advisory_unlock(99)');
setup.release();

const since = async (id: string, seq: number) =>
  (await pool.query(`SELECT seq, data || jsonb_build_object('matchId',match_id,'seq',seq,'timestamp',created_at) AS data
    FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq`, [id, seq])).rows;

// Every send reads from the database after the client's cursor, one at a time per client,
// so replay and live delivery cannot overlap, skip or repeat.
type Client = { ws: WebSocket; id: string; cursor: number; queue: Promise<void> };
const clients = new Set<Client>();
const flush = (c: Client) => {
  c.queue = c.queue.then(async () => {
    for (const { seq, data } of await since(c.id, c.cursor)) {
      if (c.ws.readyState !== WebSocket.OPEN) return;
      c.ws.send(JSON.stringify({ type: 'ball', seq, data }));
      c.cursor = seq;
    }
  }).catch(e => { console.error(e); c.ws.close(1011); });
};

const listener = new pg.Client({ connectionString: process.env.DATABASE_URL });
await listener.connect();
let boards = Promise.resolve();
const handle = (n: { channel: string; payload?: string }) => {
  if (n.channel === 'wicket') { const w = JSON.parse(n.payload!); return void notify.sendWicket(pool, w.id, w.seq).catch(e => console.error(e)); }
  if (n.channel === 'commentary') {
    const { id, ballSeq, ...data } = JSON.parse(n.payload!);
    const msg = JSON.stringify({ type: 'commentary', ballSeq, data });
    // Queued behind the ball itself, so it never arrives first.
    return clients.forEach(c => { if (c.id === id) c.queue = c.queue.then(() => { if (c.ws.readyState === WebSocket.OPEN) c.ws.send(msg); }); });
  }
  if (n.channel === 'chat') return void chat.message(pool, n.payload!).then(data => {
    const msg = JSON.stringify({ type: 'chat', data });
    clients.forEach(c => c.id === data?.matchId && c.ws.readyState === WebSocket.OPEN && c.ws.send(msg));
  }).catch(e => console.error(e));
  if (n.channel === 'ball') return clients.forEach(c => c.id === n.payload && flush(c));
  boards = boards.then(async () => {
    const msg = JSON.stringify({ type: 'leaderboard', matchId: n.payload, data: await match.leaderboard(pool, n.payload!) });
    clients.forEach(c => c.id === n.payload && c.ws.readyState === WebSocket.OPEN && c.ws.send(msg));
  }).catch(e => console.error(e));
};
listener.on('notification', handle);
bus.startBus(process.env.REDIS_URL, (channel, payload) => handle({ channel, payload }));
await listener.query('LISTEN leaderboard');
await listener.query('LISTEN chat');
await listener.query('LISTEN commentary');
await listener.query('LISTEN wicket');
// Background workers, separate from the ball path.
for (const job of [ai.comment, ai.summarize]) {
  const run = async () => { await job(pool).catch(e => console.error(e)); setTimeout(run, 500); };
  run();
}
await listener.query('LISTEN ball');

// Only the instance holding this lock simulates; the others retry, so one takes over if it dies.
const lock = new pg.Client({ connectionString: process.env.DATABASE_URL });
await lock.connect();
let leader = false;
setInterval(async () => {
  leader ||= (await lock.query('SELECT pg_try_advisory_lock(42) ok')).rows[0].ok;
  if (leader && await admin.running(pool)) await match.recordBall(pool, 'demo').catch(e => console.error(e));
}, Number(process.env.TICK_MS ?? 2500));

// Only the listed web origins may call the API from a browser.
const origins = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',');
setInterval(() => admin.heartbeat(pool, clients.size).catch(e => console.error(e)), 5000);
const server = http.createServer(async (req, res) => {
  res.setHeader('vary', 'origin');
  if (origins.includes(req.headers.origin ?? '')) {
    res.setHeader('access-control-allow-origin', req.headers.origin!);
    res.setHeader('access-control-expose-headers', 'retry-after');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'authorization, content-type' });
    return res.end();
  }
  const send = (code: number, body: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body));
  };
  try {
    const url = new URL(req.url!, 'http://x');
    if (url.pathname === '/api/health') return send(200, { status: 'ok' });
    if (req.method === 'POST' && /^\/api\/auth\/(signup|login|logout)$/.test(url.pathname))
      return send(...await authRoute(pool, url.pathname, req));
    const sim = url.pathname.match(/^\/api\/matches\/([\w-]+)\/simulate$/);
    if (req.method === 'POST' && sim) {
      if ((await authenticate(pool, req)).role !== 'ADMIN') throw new HttpError(403, 'Admins only');
      if (sim[1] !== 'demo') throw new HttpError(404, 'No match');
      return send(200, { ball: await match.recordBall(pool, 'demo') });
    }
    const room = url.pathname.match(/^\/api\/matches\/([\w-]+)\/chat$/);
    if (room && req.method === 'GET') return send(200, { messages: await chat.history(pool, room[1]) });
    if (room && req.method === 'POST') {
      const user = await authenticate(pool, req);
      return send(201, await chat.post(pool, room[1], user.id, (await body(req)).text));
    }
    if (req.method === 'GET' && url.pathname === '/api/notifications/public-key') {
      const key = notify.publicKey();
      return key ? send(200, { key }) : send(503, { error: 'Push notifications are not configured' });
    }
    if (url.pathname.startsWith('/api/notifications')) {
      const user = await authenticate(pool, req);
      if (req.method === 'GET' && url.pathname === '/api/notifications') return send(200, { notifications: await notify.list(pool, user.id) });
      if (req.method === 'POST' && url.pathname === '/api/notifications/subscribe') return send(201, await notify.subscribe(pool, user.id, await body(req)));
      if (req.method === 'POST' && url.pathname === '/api/notifications/unsubscribe') {
        await notify.unsubscribe(pool, user.id, (await body(req)).endpoint); return send(200, { subscribed: false });
      }
    }
    if (url.pathname.startsWith('/api/admin/')) {
      if ((await authenticate(pool, req)).role !== 'ADMIN') throw new HttpError(403, 'Admins only');
      if (req.method === 'GET' && url.pathname === '/api/admin/overview') {
        await admin.heartbeat(pool, clients.size);
        return send(200, await admin.overview(pool));
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/ai-check') return send(200, await ai.aiCheck());
      if (req.method === 'POST' && url.pathname === '/api/admin/simulator') {
        const { running } = await body(req);
        if (typeof running !== 'boolean') throw new HttpError(400, 'running must be true or false');
        await admin.setRunning(pool, running);
        return send(200, { running });
      }
    }
    const extra = url.pathname.match(/^\/api\/matches\/([\w-]+)\/(ask|summaries)$/);
    if (extra) {
      const [, id, what] = extra;
      if (!(await pool.query('SELECT 1 FROM matches WHERE id=$1', [id])).rowCount) throw new HttpError(404, 'No match');
      if (req.method === 'GET' && what === 'summaries')
        return send(200, { summaries: (await pool.query('SELECT innings, summary, highlights FROM summaries WHERE match_id=$1 ORDER BY innings', [id])).rows });
      if (req.method === 'POST' && what === 'ask') {
        const user = await authenticate(pool, req);
        await limit(pool, `ask:${user.id}`, 60);
        const { question } = await body(req);
        if (typeof question !== 'string' || !question.trim() || question.length > 200) throw new HttpError(400, 'Question must be 1 to 200 characters');
        return send(200, { answer: await ai.ask(pool, id, question) });
      }
    }
    const game = url.pathname.match(/^\/api\/matches\/([\w-]+)\/(predictions|predictions\/open|leaderboard)$/);
    if (game) {
      const [, id, what] = game;
      if (req.method === 'POST' && what === 'predictions') {
        const user = await authenticate(pool, req);
        if (!['FAN', 'ADMIN'].includes(user.role)) throw new HttpError(403, 'Forbidden');
        return send(201, await match.predict(pool, id, user.id, await body(req)));
      }
      if (req.method === 'GET' && what !== 'predictions') {
        const open = await match.openOver(pool, id);
        return send(200, what === 'leaderboard' ? { leaderboard: await match.leaderboard(pool, id) } : open);
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/matches') return send(200, await data.list(pool, url.searchParams));
    const m = url.pathname.match(/^\/api\/matches\/([\w-]+)(\/balls|\/scorecard)?$/);
    if (req.method !== 'GET' || !m) return send(404, { error: 'Not found' });
    if (m[2] === '/scorecard') return send(200, await data.fullScorecard(pool, m[1], url.searchParams));
    const info = await data.matchInfo(pool, m[1]);
    if (!m[2]) return send(200, info);
    const seq = Number(url.searchParams.get('since') ?? 0);
    if (!Number.isInteger(seq) || seq < 0) return send(400, { error: 'Invalid since' });
    send(200, { balls: (await since(m[1], seq)).map(r => r.data) });
  } catch (e) {
    if (e instanceof HttpError && e.retryAfter) res.setHeader('retry-after', e.retryAfter);
    if (e instanceof HttpError) return send(e.code, { error: e.message });
    console.error(e); send(500, { error: 'Server error' }); }
});

new WebSocketServer({ server, path: '/ws' }).on('connection', (ws, req) => {
  const q = new URL(req.url!, 'http://x').searchParams;
  const cursor = Number(q.get('since') ?? 0);
  if (!Number.isInteger(cursor) || cursor < 0) return ws.close(1008);
  const c: Client = { ws, id: q.get('matchId') ?? 'demo', cursor, queue: Promise.resolve() };
  clients.add(c);
  ws.on('close', () => clients.delete(c));
  flush(c);
});
server.listen(Number(process.env.PORT ?? 4000));
