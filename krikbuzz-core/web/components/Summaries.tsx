'use client';
import { useEffect, useState } from 'react';
import { api } from '../lib/useMatch';

export function Summaries({ innings }: { innings: number }) {
  const [list, setList] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/summaries').then(d => { setList(d.summaries.slice(-5).reverse()); setError(''); }).catch(e => setError(e.message)); }, [innings]);
  if (error) return <p className="panel error" role="alert">{error}</p>;
  if (!list) return <p className="panel">Loading…</p>;
  if (!list.length) return <p className="panel">A summary appears when an innings ends.</p>;
  return <>{list.map(s => <section className="panel" key={s.innings}>
    <h2>{s.summary}</h2><ul>{s.highlights.map((h: string) => <li key={h}>{h}</li>)}</ul>
  </section>)}</>;
}
