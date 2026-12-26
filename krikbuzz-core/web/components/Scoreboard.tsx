import type { Status, Ball } from '../lib/feed';
import { mark } from './BallFeed';

export function Scoreboard({ card, status, offline, cardAt, balls }: { card: any; status: Status; offline: boolean; cardAt: number | null; balls: Ball[] }) {
  const m = card.match, inn = card.inningsList.find((i: any) => i.innings === card.innings);
  const started = card.innings === m.currentInnings, p = started ? card.projection : null;
  const figures = (name: string) => inn?.batters.find((b: any) => b.name === name) ?? { runs: 0, balls: 0 };
  const bowler = inn?.bowlers.find((b: any) => b.name === card.current?.lastBowler);
  const stats = [['Overs', started ? card.overs : '0.0'], ['Run rate', started ? card.runRate : 0], ['Target', m.target], ['Required', p?.requiredRate], ['Projected', p?.projectedScore]].filter(([, v]) => v != null);
  return (
    <section className="panel board" aria-label="Scoreboard">
      <div className="between">
        <span className={`badge ${offline ? 'offline' : status}`} role="status">{offline ? 'OFFLINE' : status === 'live' ? (m.status === 'LIVE' ? '● LIVE' : m.status) : status === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</span>
        <span className="muted small">{m.format} · Innings {m.currentInnings}{m.venue ? ` · ${m.venue}` : ''}</span>
      </div>
      {offline && <p className="muted small" data-testid="stale">Not live. Showing the scorecard from {cardAt ? new Date(cardAt).toLocaleTimeString() : 'an earlier visit'}.</p>}
      <h1 className="sr">{m.teamA?.name} v {m.teamB?.name}</h1>
      <div className="teams">
        {[m.teamA, m.teamB].map((t: any) => <div key={t?.id} className={`team ${t?.id === m.battingTeam?.id ? 'bat' : ''}`}>
          <img src={t?.logoUrl} alt="" width={44} height={44} /><div><b>{t?.shortName}</b><small>{t?.name}</small></div></div>)}
      </div>
      <p className="score"><b>{m.battingTeam?.shortName}</b> <span data-testid="score">{started ? `${card.total}/${card.wickets}` : '0/0'}</span></p>
      <ul className="stats" aria-label="Match figures">{stats.map(([k, v]) => <li key={k as string}><small>{k}</small><b>{v}</b></li>)}</ul>
      {p?.runsRemaining != null && <p className="need" data-testid="chase"><b>Need {p.runsRemaining}</b> from {p.ballsRemaining} balls</p>}
      {balls.length > 0 && <ol className="recent" aria-label="Recent deliveries">{balls.slice(-6).map(b => <li key={b.seq}><span className={`chip ${b.isWicket ? 'w' : b.batterRuns >= 4 ? 'big' : ''}`}>{mark(b)}</span></li>)}</ol>}
      {card.current ? <ul className="players">
        {[card.current.striker, card.current.nonStriker].map((n: string, i: number) => <li key={n}><span>{n}{i === 0 && <i className="strike" title="On strike"> ●</i>}</span><b>{figures(n).runs} <small>({figures(n).balls})</small></b></li>)}
        {bowler && <li><span>{bowler.name} <small className="muted">bowling</small></span><b>{bowler.wickets}/{bowler.runs} <small>({bowler.overs})</small></b></li>}
      </ul> : <p className="muted">Innings break</p>}
      {m.lastResult && <p className="muted small">Previous result: {m.lastResult}</p>}
    </section>
  );
}
