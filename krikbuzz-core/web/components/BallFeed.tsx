import type { Ball } from '../lib/feed';

export const mark = (b: Ball) => b.isWicket ? 'W' : b.extraType === 'wide' ? 'Wd' : b.extraType === 'noball' ? `Nb+${b.batterRuns}` : String(b.batterRuns);

export function BallFeed({ balls }: { balls: Ball[] }) {
  if (!balls.length) return <p className="panel">Waiting for the first ball…</p>;
  return (
    <ol className="panel feed" aria-label="Ball by ball, newest first">
      {[...balls].reverse().map(b => (
        <li key={b.seq} data-seq={b.seq}>
          <span className={`chip ${b.isWicket ? 'w' : b.batterRuns >= 4 ? 'big' : ''}`}>{mark(b)}</span>
          <div>
            <b>Inn {b.innings} · {b.over}.{b.ballNumber}</b> {b.bowlerName} to {b.strikerName}
            <div className="muted">{b.batterRuns} off the bat, {b.extras} extra, {b.totalRuns} total{b.isWicket && ', WICKET'}</div>
            <div>{b.commentary ?? <i className="muted">Commentary on its way…</i>}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
