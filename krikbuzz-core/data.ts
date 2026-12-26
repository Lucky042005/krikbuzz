import type pg from 'pg';
import { scorecard, overs } from './engine.ts';
import { HttpError } from './auth.ts';

const TEAMS: [string, string, string, string, string[]][] = [
  ['mm', 'Mumbai Mavericks', 'MM', '1d4ed8', ['Arjun Mehta', 'Kabir Rao', 'Rohan Iyer', 'Dev Kulkarni', 'Nikhil Sen', 'Aman Gill', 'Yash Patil', 'Farhan Ali', 'Sameer Nair', 'Vivek Das', 'Ishan Roy']],
  ['ds', 'Delhi Strikers', 'DS', 'b91c1c', ['Aarav Khanna', 'Manav Bedi', 'Karan Sethi', 'Rahul Verma', 'Tarun Joshi', 'Harsh Malik', 'Pranav Bhatt', 'Zaid Khan', 'Mohit Saini', 'Ankit Tyagi', 'Varun Chopra']]];

// Additive only: nothing is dropped and no stored value is overwritten.
export async function migrate(db: pg.PoolClient) {
  await db.query(`
  CREATE TABLE IF NOT EXISTS teams(id text PRIMARY KEY, name text NOT NULL, short_name text NOT NULL, logo_url text);
  CREATE TABLE IF NOT EXISTS players(id text PRIMARY KEY, team_id text NOT NULL REFERENCES teams, name text NOT NULL, position int NOT NULL,
    role text NOT NULL, batting_style text, bowling_style text, image_url text, UNIQUE(team_id, position));
  ALTER TABLE matches ADD COLUMN IF NOT EXISTS team_a text REFERENCES teams, ADD COLUMN IF NOT EXISTS team_b text REFERENCES teams,
    ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'LIVE' CHECK (status IN ('UPCOMING','LIVE','COMPLETED')),
    ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'T20', ADD COLUMN IF NOT EXISTS venue text,
    ADD COLUMN IF NOT EXISTS start_time timestamptz NOT NULL DEFAULT now();`);
  for (const [id, name, short, colour, names] of TEAMS) {
    const logo = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><circle cx='20' cy='20' r='20' fill='%23${colour}'/><text x='20' y='25' fill='white' text-anchor='middle'>${short}</text></svg>`;
    await db.query('INSERT INTO teams VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING', [id, name, short, logo]);
    for (const [i, n] of names.entries()) await db.query(`INSERT INTO players(id,team_id,name,position,role,batting_style,bowling_style)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, [`${id}-${i + 1}`, id, n, i + 1, i < 5 ? 'Batter' : i === 5 ? 'Wicketkeeper' : 'Bowler',
      i % 3 ? 'Right-hand bat' : 'Left-hand bat', i < 6 ? null : i % 2 ? 'Right-arm fast' : 'Off spin']);
  }
  await db.query(`UPDATE matches SET team_a='mm', team_b='ds', venue='Krikbuzz Demo Ground' WHERE id='demo' AND team_a IS NULL`);
  await db.query(`CREATE OR REPLACE VIEW innings AS SELECT b.match_id, (b.data->>'innings')::int AS innings,
    CASE WHEN (b.data->>'innings')::int % 2 = 1 THEN m.team_a ELSE m.team_b END AS batting_team,
    CASE WHEN (b.data->>'innings')::int % 2 = 1 THEN m.team_b ELSE m.team_a END AS bowling_team,
    sum((b.data->>'runs')::int + (b.data->>'extras')::int)::int AS runs,
    count(*) FILTER (WHERE (b.data->>'isWicket')::boolean)::int AS wickets,
    count(*) FILTER (WHERE (b.data->>'isLegal')::boolean)::int AS legal,
    bool_or(coalesce((b.data->>'endsInnings')::boolean,false)) AS ended
    FROM balls b JOIN matches m ON m.id=b.match_id GROUP BY b.match_id, 2, m.team_a, m.team_b`);
  // Fill the new fields on balls stored before this change by replaying strike rotation.
  const old = (await db.query(`SELECT match_id, seq, data FROM balls WHERE NOT data ? 'nonStriker' ORDER BY match_id, seq`)).rows;
  let key = '', other = 2, wickets = 0;
  for (const { match_id, seq, data: b } of old) {
    if (key !== `${match_id}/${b.innings}`) { key = `${match_id}/${b.innings}`; other = b.batter === 2 ? 1 : 2; wickets = 0; }
    const extra = await details(db, match_id, b, other);
    let striker = b.batter;
    if (b.isWicket) striker = ++wickets + 2;
    if (b.runs % 2) [striker, other] = [other, striker];
    if (b.isLegal && b.ballNumber === 6) [striker, other] = [other, striker];
    await db.query('UPDATE balls SET data = $3::jsonb || data WHERE match_id=$1 AND seq=$2', [match_id, seq, extra]);
  }
}

const sides = (m: any, innings: number) => innings % 2 ? [m.team_a, m.team_b] : [m.team_b, m.team_a];
export async function details(db: pg.Pool | pg.PoolClient, id: string, b: any, nonStriker: number) {
  const m = (await db.query('SELECT team_a, team_b FROM matches WHERE id=$1', [id])).rows[0];
  const [bat, bowl] = sides(m, b.innings);
  const rows = (await db.query('SELECT team_id, position, name FROM players WHERE team_id = ANY($1)', [[bat, bowl]])).rows;
  const name = (team: string, pos: number, label: string) => rows.find(r => r.team_id === team && r.position === pos)?.name ?? label;
  const strikerName = name(bat, b.batter, `Batter ${b.batter}`);
  return { nonStriker, strikerName, nonStrikerName: name(bat, nonStriker, `Batter ${nonStriker}`),
    bowlerName: name(bowl, b.bowler + 6, `Bowler ${b.bowler}`), batterRuns: b.runs, totalRuns: b.runs + b.extras,
    wicketType: b.isWicket ? 'bowled' : null, dismissed: b.isWicket ? strikerName : null };
}

export function card(balls: any[]) {
  const batters = new Map<string, any>(), bowlers = new Map<string, any>(), fallOfWickets: any[] = [], partnerships: any[] = [];
  let score = 0, legal = 0, stand = 0, wides = 0, noBalls = 0;
  const batter = (name: string) => batters.get(name) ?? batters.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false }).get(name);
  for (const b of balls) {
    const x = batter(b.strikerName); batter(b.nonStrikerName);
    const y = bowlers.get(b.bowlerName) ?? bowlers.set(b.bowlerName, { name: b.bowlerName, legalBalls: 0, runs: 0, wickets: 0 }).get(b.bowlerName);
    x.runs += b.runs; x.balls += +(b.extraType !== 'wide'); x.fours += +(b.runs === 4); x.sixes += +(b.runs === 6);
    y.runs += b.runs + b.extras; y.legalBalls += +b.isLegal; y.wickets += +b.isWicket;
    score += b.runs + b.extras; stand += b.runs + b.extras; legal += +b.isLegal;
    wides += +(b.extraType === 'wide'); noBalls += +(b.extraType === 'noball');
    if (b.isWicket) {
      x.out = true; x.dismissal = `b ${b.bowlerName}`;
      fallOfWickets.push({ wicket: fallOfWickets.length + 1, score, over: overs(legal), player: b.strikerName });
      partnerships.push({ batters: [b.strikerName, b.nonStrikerName], runs: stand, unbroken: false }); stand = 0;
    }
  }
  const last = balls.at(-1);
  if (last && !last.isWicket) partnerships.push({ batters: [last.strikerName, last.nonStrikerName], runs: stand, unbroken: true });
  return { ...scorecard(balls), extrasBreakdown: { wides, noBalls }, fallOfWickets, partnerships,
    batters: [...batters.values()].map(p => ({ ...p, strikeRate: p.balls ? +((100 * p.runs) / p.balls).toFixed(2) : 0 })),
    bowlers: [...bowlers.values()].map(p => ({ ...p, overs: overs(p.legalBalls), economy: p.legalBalls ? +((6 * p.runs) / p.legalBalls).toFixed(2) : 0 })) };
}

export async function matchInfo(pool: pg.Pool, id: string) {
  const m = (await pool.query('SELECT * FROM matches WHERE id=$1', [id])).rows[0];
  if (!m) throw new HttpError(404, 'No match');
  const teams = (await pool.query('SELECT id, name, short_name AS "shortName", logo_url AS "logoUrl" FROM teams WHERE id = ANY($1)', [[m.team_a, m.team_b]])).rows;
  const team = (t: string) => teams.find(x => x.id === t) ?? null;
  const n: number = m.state.innings, [bat, bowl] = sides(m, n);
  const all = (await pool.query('SELECT * FROM innings WHERE match_id=$1 AND innings >= $2 ORDER BY innings', [id, n - 3])).rows;
  const done = (i: any) => i.ended || i.legal >= 120 || i.wickets >= 10;
  const chase = all.filter(i => i.innings % 2 === 0 && done(i)).at(-1), first = chase && all.find(i => i.innings === chase.innings - 1);
  const result = !first ? null : chase.runs > first.runs ? `${team(chase.batting_team)?.name} won by ${10 - chase.wickets} wickets`
    : chase.runs < first.runs ? `${team(first.batting_team)?.name} won by ${first.runs - chase.runs} runs` : 'Match tied';
  const prior = n % 2 === 0 ? all.find(i => i.innings === n - 1) : null;
  return { id, teamA: team(m.team_a), teamB: team(m.team_b), status: m.status, format: m.format, venue: m.venue, startTime: m.start_time,
    currentInnings: n, lastSeq: m.seq as number, battingTeam: team(bat), bowlingTeam: team(bowl), target: prior ? prior.runs + 1 : null, lastResult: result };
}

const int = (v: string | null, fallback: number, max: number) => {
  const n = v === null ? fallback : Number(v);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(400, 'Invalid pagination');
  return n;
};
export async function list(pool: pg.Pool, q: URLSearchParams) {
  const page = int(q.get('page'), 1, 100000), limit = int(q.get('limit'), 10, 50), status = q.get('status');
  if (status && !['UPCOMING', 'LIVE', 'COMPLETED'].includes(status)) throw new HttpError(400, 'Invalid status');
  const { rows } = await pool.query(`SELECT id FROM matches WHERE $1::text IS NULL OR status=$1 ORDER BY (id='demo') DESC, start_time DESC, id LIMIT $2 OFFSET $3`,
    [status, limit, (page - 1) * limit]);
  const total = (await pool.query('SELECT count(*)::int n FROM matches WHERE $1::text IS NULL OR status=$1', [status])).rows[0].n;
  return { matches: await Promise.all(rows.map(r => matchInfo(pool, r.id))), page, limit, total };
}

// One computation per ball for all viewers: the key includes the match's latest ball number.
export const stats = { computed: 0 };
const cache = new Map<string, Promise<any>>();
export async function fullScorecard(pool: pg.Pool, id: string, q: URLSearchParams) {
  const seq = (await pool.query('SELECT seq FROM matches WHERE id=$1', [id])).rows[0]?.seq;
  if (seq === undefined) throw new HttpError(404, 'No match');
  const key = `${id}:${seq}:${q.get('limit')}:${q.get('before')}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = computeScorecard(pool, id, q); cache.set(key, hit);
    hit.catch(() => cache.delete(key));
    if (cache.size > 50) cache.delete(cache.keys().next().value!);
  }
  return hit;
}
async function computeScorecard(pool: pg.Pool, id: string, q: URLSearchParams) {
  stats.computed++;
  const match = await matchInfo(pool, id), limit = int(q.get('limit'), 2, 10), before = int(q.get('before'), match.currentInnings + 1, 1000000);
  const { rows } = await pool.query(`SELECT data FROM balls WHERE match_id=$1 AND (data->>'innings')::int < $2
    AND (data->>'innings')::int >= $2 - $3 ORDER BY seq`, [id, before, limit]);
  const balls = rows.map(r => r.data);
  const innings = [...new Set<number>(balls.map(b => b.innings))].map(n => ({ innings: n,
    battingTeam: (n % 2 ? match.teamA : match.teamB)?.name ?? null, ...card(balls.filter(b => b.innings === n)) }));
  const s = (await pool.query('SELECT state FROM matches WHERE id=$1', [id])).rows[0].state;
  const now = (await pool.query(`SELECT data FROM balls WHERE match_id=$1 AND (data->>'innings')::int=$2 ORDER BY seq DESC LIMIT 1`, [id, s.innings])).rows[0]?.data;
  const names = (await pool.query('SELECT position, name FROM players WHERE team_id=$1', [match.battingTeam?.id])).rows;
  const name = (p: number) => names.find(r => r.position === p)?.name ?? `Batter ${p}`;
  const over = s.done || s.legal >= 120 || s.wickets >= 10;
  const currentBalls = innings.find(i => i.innings === match.currentInnings) ?? innings.at(-1);
  const cur = currentBalls?.innings === match.currentInnings, chasing = cur && match.target !== null;
  const live = scorecard(balls.filter(b => b.innings === currentBalls?.innings));
  const projection = cur ? { ballsRemaining: 120 - live.legalBalls,
    runsRemaining: chasing ? Math.max(0, match.target! - live.total) : null,
    requiredRate: chasing && live.total < match.target! && live.legalBalls < 120 ? +(((match.target! - live.total) * 6) / (120 - live.legalBalls)).toFixed(2) : null,
    projectedScore: !chasing && live.legalBalls >= 6 ? Math.round((live.total / live.legalBalls) * 120) : null } : null;
  // Top-level totals are kept for existing clients.
  return { ...scorecard(balls.filter(b => b.innings === currentBalls?.innings)), innings: currentBalls?.innings ?? match.currentInnings, match,
    projection, current: over ? null : { striker: name(s.striker), nonStriker: name(s.other), lastBowler: now?.bowlerName ?? null }, inningsList: innings };
}
