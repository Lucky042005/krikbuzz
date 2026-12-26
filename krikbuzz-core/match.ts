import type pg from 'pg';
import { nextBall } from './engine.ts';
import { emit, flushEvents, discardEvents } from './bus.ts';
import { details } from './data.ts';
import { HttpError } from './auth.ts';

export const schema = `
CREATE TABLE IF NOT EXISTS predictions(id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  match_id text NOT NULL REFERENCES matches ON DELETE CASCADE, innings int NOT NULL, over_no int NOT NULL,
  bucket text NOT NULL CHECK (bucket IN ('0-5','6-10','11+')), points int, void boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id, match_id, innings, over_no));
CREATE INDEX IF NOT EXISTS predictions_over ON predictions(match_id, innings, over_no);
CREATE TABLE IF NOT EXISTS over_scores(match_id text REFERENCES matches ON DELETE CASCADE, innings int, over_no int,
  runs int NOT NULL, PRIMARY KEY(match_id, innings, over_no));`;
const BUCKETS = ['0-5', '6-10', '11+'];
type Db = pg.Pool | pg.PoolClient;

async function tx<T>(pool: pg.Pool, work: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try { await db.query('BEGIN'); const out = await work(db); await db.query('COMMIT'); await flushEvents(db); return out; }
  catch (e) { discardEvents(db); await db.query('ROLLBACK').catch(() => {}); throw e; }
  finally { db.release(); }
}

// The first over with no delivery yet. A wide or no-ball also starts an over.
export async function openOver(db: Db, id: string) {
  const m = (await db.query('SELECT seq, state FROM matches WHERE id=$1', [id])).rows[0];
  if (!m) throw new HttpError(404, 'No match');
  const s = m.state, last = (await db.query('SELECT data FROM balls WHERE match_id=$1 AND seq=$2', [id, m.seq])).rows[0]?.data;
  let innings: number = s.innings, over = Math.floor(s.legal / 6);
  if (last?.innings === innings && last.over === over) over++;
  if (s.done || s.wickets >= 10 || s.legal >= 120 || over >= 20) { innings++; over = 0; }
  return { innings, over };
}

// Takes the same row lock as recordBall, so a submission cannot slip past a ball being saved.
export const predict = (pool: pg.Pool, id: string, userId: number, b: any) => tx(pool, async db => {
  const { innings, over, bucket } = b;
  if (!Number.isInteger(innings) || innings < 1 || !Number.isInteger(over) || over < 0 || over > 19 || !BUCKETS.includes(bucket))
    throw new HttpError(400, 'Invalid innings, over or bucket');
  await db.query('SELECT 1 FROM matches WHERE id=$1 FOR UPDATE', [id]);
  const open = await openOver(db, id);
  if (innings < open.innings || (innings === open.innings && over < open.over)) throw new HttpError(409, 'Predictions for this over are closed');
  if (innings !== open.innings || over !== open.over) throw new HttpError(400, 'Only the upcoming over can be predicted');
  const r = await db.query(`INSERT INTO predictions(user_id,match_id,innings,over_no,bucket) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT (user_id,match_id,innings,over_no) DO NOTHING RETURNING id, innings, over_no AS over, bucket`, [userId, id, innings, over, bucket]);
  if (!r.rowCount) throw new HttpError(409, 'You already predicted this over');
  return r.rows[0];
});

// Call inside a transaction. Does nothing unless the over has 6 legal balls and is not yet scored.
export async function scoreOver(db: Db, id: string, innings: number, over: number) {
  const t = (await db.query(`SELECT coalesce(sum((data->>'runs')::int + (data->>'extras')::int),0)::int runs,
    count(*) FILTER (WHERE (data->>'isLegal')::boolean)::int legal FROM balls
    WHERE match_id=$1 AND (data->>'innings')::int=$2 AND (data->>'over')::int=$3`, [id, innings, over])).rows[0];
  if (t.legal !== 6) return false;
  const first = await db.query('INSERT INTO over_scores VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [id, innings, over, t.runs]);
  if (!first.rowCount) return false;
  const actual = t.runs <= 5 ? 0 : t.runs <= 10 ? 1 : 2;
  const points = BUCKETS.map((_, i) => [10, 3, 0][Math.abs(i - actual)]);
  const scored = await db.query(`UPDATE predictions SET points = CASE bucket WHEN '0-5' THEN $4::int WHEN '6-10' THEN $5::int ELSE $6::int END
    WHERE match_id=$1 AND innings=$2 AND over_no=$3 AND points IS NULL AND NOT void`, [id, innings, over, ...points]);
  if (scored.rowCount) await emit(db, 'leaderboard', id);
  return true;
}

export const recordBall = (pool: pg.Pool, id: string, rand = Math.random) => tx(pool, async db => {
  const m = (await db.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [id])).rows[0];
  const next = nextBall(m.state, rand), state = next.state;
  const nonStriker = next.ball.batter === m.state.other && next.ball.innings === m.state.innings ? m.state.striker
    : next.ball.innings === m.state.innings ? m.state.other : 2;
  const ball: any = { ...next.ball, ...await details(db, id, next.ball, nonStriker) };
  // A chase ends as soon as the target is passed.
  const prior = ball.innings % 2 === 0 && (await db.query('SELECT runs FROM innings WHERE match_id=$1 AND innings=$2', [id, ball.innings - 1])).rows[0];
  const soFar = prior && (await db.query('SELECT runs FROM innings WHERE match_id=$1 AND innings=$2', [id, ball.innings])).rows[0];
  if (prior && (soFar?.runs ?? 0) + ball.totalRuns > prior.runs) state.done = true;
  ball.endsInnings = !!state.done || state.wickets >= 10 || state.legal >= 120;
  await db.query('UPDATE matches SET seq=$2, state=$3 WHERE id=$1', [id, m.seq + 1, state]);
  await db.query('INSERT INTO balls(match_id,seq,data) VALUES($1,$2,$3)', [id, m.seq + 1, ball]);
  if (ball.isLegal && state.legal % 6 === 0) await scoreOver(db, id, ball.innings, ball.over);
  // Innings over: anything still unscored (cut-short or never-bowled overs) is void.
  if (ball.endsInnings)
    await db.query('UPDATE predictions SET void=true WHERE match_id=$1 AND innings=$2 AND points IS NULL', [id, ball.innings]);
  if (ball.isWicket) await emit(db, 'wicket', JSON.stringify({ id, seq: m.seq + 1 }));
  await emit(db, 'ball', id);
  return { seq: m.seq + 1, ...ball };
});

export const leaderboard = async (pool: pg.Pool, id: string) => (await pool.query(`
  SELECT rank() OVER (ORDER BY sum(p.points) DESC, count(*) FILTER (WHERE p.points=10) DESC)::int AS rank, u.name,
    sum(p.points)::int AS "totalPoints", count(*) FILTER (WHERE p.points=10)::int AS "correctPredictions",
    round(100.0 * count(*) FILTER (WHERE p.points=10) / count(*), 1)::float AS accuracy
  FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id=$1 AND p.points IS NOT NULL
  GROUP BY u.id ORDER BY rank, u.name, u.id LIMIT 100`, [id])).rows;
