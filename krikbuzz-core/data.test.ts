import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';

process.env.JWT_SECRET = 'test-only-secret-0123456789abcdef0123';
process.env.GROQ_API_KEY = '';
const { recordBall } = await import('./match.ts');
const { ask, validLine } = await import('./ai.ts');
const { start } = await import('./engine.ts');
const { fullScorecard, stats } = await import('./data.ts');
const admin = await import('./admin.ts');
const roll = (a: number, b = 0) => { let i = 0; return () => [a, b][i++] ?? 0; };
const one = () => roll(0.5, 0.35), four = () => roll(0.5, 0.85), six = () => roll(0.5, 0.95), wicket = () => roll(0.99), wide = () => roll(0.01), noballSix = () => roll(0.05, 0.95);

test('match data, scorecard, chase and named answers', { timeout: 40000 }, async () => {
  const server = spawn('node', ['--experimental-strip-types', 'server.ts'], { stdio: 'ignore', env: { ...process.env, PORT: '4109', TICK_MS: '600000' } });
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const id = `data-${Date.now()}`;
  const get = async (path: string) => { const r = await fetch(`http://localhost:4109${path}`); return { code: r.status, data: await r.json() as any }; };
  try {
    for (let i = 0; i < 300; i++) { try { await get('/api/health'); break; } catch { await sleep(100); } }
    await pool.query(`INSERT INTO matches(id,seq,state,team_a,team_b) VALUES($1,0,$2,'mm','ds')`, [id, start()]);
    for (const b of [one, wide, noballSix, wicket, four]) await recordBall(pool, id, b());

    const list = (await get('/api/matches?limit=1')).data;
    assert.equal(list.matches[0].id, 'demo');
    assert.equal(list.matches[0].teamA.name, 'Mumbai Mavericks');
    assert.equal((await get(`/api/matches/${id}`)).data.bowlingTeam.shortName, 'DS');
    assert.equal((await get('/api/matches/nope')).code, 404);
    assert.equal((await get('/api/matches?page=0')).code, 400);
    assert.equal((await pool.query(`SELECT count(*)::int n FROM players WHERE team_id IN ('mm','ds')`)).rows[0].n, 22);

    const sc = (await get(`/api/matches/${id}/scorecard`)).data, inn = sc.inningsList[0];
    assert.deepEqual([inn.total, inn.wickets, inn.legalBalls, inn.overs, inn.extras], [13, 1, 3, '0.3', 2]);
    assert.deepEqual([sc.projection.ballsRemaining, sc.projection.projectedScore, sc.projection.runsRemaining], [117, null, null]);
    assert.deepEqual(inn.extrasBreakdown, { wides: 1, noBalls: 1 });
    assert.deepEqual(inn.fallOfWickets, [{ wicket: 1, score: 9, over: '0.2', player: 'Kabir Rao' }]);
    assert.deepEqual(inn.partnerships.map((p: any) => p.runs), [9, 4]);
    const bat = Object.fromEntries(inn.batters.map((p: any) => [p.name, [p.runs, p.balls]]));
    assert.deepEqual(bat, { 'Arjun Mehta': [1, 1], 'Kabir Rao': [6, 2], 'Rohan Iyer': [4, 1] });
    assert.deepEqual([inn.bowlers[0].name, inn.bowlers[0].runs, inn.bowlers[0].wickets, inn.bowlers[0].overs], ['Pranav Bhatt', 13, 1, '0.3']);
    assert.equal(inn.batters.reduce((n: number, p: any) => n + p.runs, 0) + inn.extras, inn.total);
    assert.equal(await ask(pool, id, 'How many runs did Kabir Rao score?'), 'Kabir Rao has 6 runs from 2 balls.');
    assert.equal(await ask(pool, id, "What are Pranav Bhatt's bowling figures?"), 'Pranav Bhatt: 1 wickets for 13 runs in 0.3 overs.');
    assert.equal(await ask(pool, id, 'Which team is batting?'), 'Mumbai Mavericks are batting in innings 1.');

    const before = stats.computed;
    const cards = await Promise.all(Array.from({ length: 25 }, () => fullScorecard(pool, id, new URLSearchParams())));
    assert.equal(stats.computed - before, 1, 'concurrent viewers share one computation per ball');
    assert.equal(cards[0].total, 13);
    await admin.setRunning(pool, false, 0.005);
    assert.equal(await admin.running(pool), false);
    await sleep(500);
    assert.equal(await admin.running(pool), true, 'a stopped simulator resumes by itself');
    await pool.query(`DELETE FROM settings WHERE key='simulator'`);
    await pool.query('UPDATE matches SET state = state || $2 WHERE id=$1', [id, { wickets: 9 }]);
    await recordBall(pool, id, wicket());
    for (const b of [six, six]) await recordBall(pool, id, b());
    assert.equal((await get(`/api/matches/${id}`)).data.target, 14);
    const chase = (await get(`/api/matches/${id}/scorecard`)).data.projection;
    assert.deepEqual([chase.runsRemaining, chase.ballsRemaining], [2, 118]);
    assert.equal((await recordBall(pool, id, four())).endsInnings, true);
    assert.equal(await ask(pool, id, 'Who won?'), 'Last completed match: Delhi Strikers won by 10 wickets.');
    const next = await recordBall(pool, id, one());
    assert.deepEqual([next.innings, next.strikerName], [3, 'Arjun Mehta']);

    const dot: any = { runs: 0, extras: 0, extraType: null, isWicket: false };
    for (const line of ['He is gone!', 'Into the stands!', 'Caught at slip.', 'A quick single.', 'What a boundary!', 'That is a wide.']) assert.equal(validLine(line, dot), false, line);
    assert.equal(validLine('Solid defence, no run.', dot), true);
  } finally {
    server.kill();
    await pool.query('DELETE FROM balls WHERE match_id=$1', [id]); await pool.query('DELETE FROM matches WHERE id=$1', [id]); await pool.end();
  }
});
