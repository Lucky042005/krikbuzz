'use client';
import { useState } from 'react';
import { api } from '../lib/useMatch';

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return <div className="scroll"><table><thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody></table></div>;
}

export function Scorecard({ latest }: { latest: any[] }) {
  const [older, setOlder] = useState<any[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'end'>('idle');
  // Keep loaded innings when the latest window moves on.
  const all = [...new Map([...older, ...latest].map(i => [i.innings, i])).values()].sort((a, b) => b.innings - a.innings);
  const oldest = all.at(-1)?.innings ?? 1;
  const more = async () => {
    setState('loading');
    try {
      const { inningsList } = await api(`/scorecard?limit=2&before=${oldest}`);
      setOlder(o => [...o, ...inningsList]); setState(inningsList.length ? 'idle' : 'end');
    } catch { setState('error'); }
  };
  if (!all.length) return <p className="panel">No innings yet.</p>;
  return <>
    {all.map(i => <section className="panel" key={i.innings}>
      <h2>Innings {i.innings}: {i.battingTeam} {i.total}/{i.wickets} ({i.overs} ov)</h2>
      <Table head={['Batter', 'R', 'B', '4s', '6s', 'SR']} rows={i.batters.map((b: any) => [`${b.name}${b.out ? ` (${b.dismissal})` : ' *'}`, b.runs, b.balls, b.fours, b.sixes, b.strikeRate])} />
      <p>Extras {i.extras} (wides {i.extrasBreakdown.wides}, no-balls {i.extrasBreakdown.noBalls}) · Run rate {i.runRate}</p>
      <Table head={['Bowler', 'O', 'R', 'W', 'Econ']} rows={i.bowlers.map((b: any) => [b.name, b.overs, b.runs, b.wickets, b.economy])} />
      <p className="muted">Partnerships: {i.partnerships.map((x: any) => `${x.batters.join(' & ')} ${x.runs}${x.unbroken ? '*' : ''}`).join(' · ') || 'none'}</p>
      <p className="muted">Fall of wickets: {i.fallOfWickets.map((f: any) => `${f.score}/${f.wicket} ${f.player} (${f.over})`).join(', ') || 'none'}</p>
    </section>)}
    {state !== 'end' && oldest > 1 && <button onClick={more} disabled={state === 'loading'}>{state === 'loading' ? 'Loading…' : state === 'error' ? 'Failed. Try again' : 'Load older innings'}</button>}
  </>;
}
