'use client';
import { useEffect, useState } from 'react';
import { useSession, Account } from '../../components/Account';
import { SiteHeader } from '../../components/SiteHeader';

const Tile = ({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) =>
  <li className={tone}><small>{label}</small><b>{value}</b></li>;

export default function Admin() {
  const session = useSession();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const load = () => session.call('/api/admin/overview').then(d => { setData(d); setError(''); }).catch(e => { setData(null); setError(e.message); });
  useEffect(() => { if (!session.value) return setData(null); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [session.value]);
  const act = (path: string, body: unknown) => session.call(path, body).then(load).catch(e => setError(e.message));
  const ai = data?.ai, t = data?.totals;
  const [check, setCheck] = useState('');
  const testAi = () => { setCheck('Testing…'); session.call('/api/admin/ai-check', {}).then(r => setCheck(r.ok ? `AI works: ${r.servedModel ?? r.model} answered in ${r.latencyMs} ms.` : `AI check failed: ${r.error}`)).catch(e => setCheck(e.message)); };
  return <><SiteHeader session={session} badge="ADMIN" /><main>
    <Account session={session} />
    {error && <p className="panel error" role="alert">{error}</p>}
    {session.value && !data && !error && <div className="panel" role="status" aria-label="Loading"><div className="sk big" /><div className="sk" /></div>}
    {session.value && data && <>
      <section className="panel">
        <h2>System</h2>
        <ul className="stats" aria-label="System status">
          <Tile label="API" value={data.health} tone="ok" />
          <Tile label="Live connections" value={data.connections} />
          <Tile label="Simulator" value={<span data-testid="sim">{data.simulatorRunning ? 'running' : 'stopped'}</span>} tone={data.simulatorRunning ? 'ok' : 'warn'} />
          <Tile label="Event bus" value={data.bus.mode} tone={data.bus.configured && data.bus.mode !== 'redis' ? 'warn' : ''} />
          <Tile label="AI" value={!ai.configured ? 'not set up' : ai.lastError && !ai.lastOk ? 'failing' : ai.lastOk ? 'healthy' : 'idle'} tone={!ai.configured || ai.lastError ? 'warn' : 'ok'} />
          <Tile label="AI model" value={ai.servedModel ?? ai.model} />
        </ul>
        {data.simulatorResumesAt && <p className="muted small">Resumes automatically at {new Date(data.simulatorResumesAt).toLocaleTimeString()}.</p>}
        {ai.lastError && <p className="muted small">Last AI error: {ai.lastError}</p>}
        <button onClick={() => act('/api/admin/simulator', { running: !data.simulatorRunning })}>{data.simulatorRunning ? 'Stop simulator' : 'Start simulator'}</button>
        <button onClick={() => act('/api/matches/demo/simulate', {})}>Bowl one ball</button>
        <button onClick={testAi}>Test AI now</button>
        {check && <p role="status" data-testid="ai-check">{check}</p>}
        {data.matches.map((m: any) => <p key={m.id} className="muted">{m.id}: innings {m.innings}, ball <span data-testid="seq">{m.lastSeq}</span></p>)}
      </section>
      <section className="panel"><h2>Activity</h2>
        <ul className="stats" aria-label="Totals">{Object.entries(t).map(([k, v]) => <Tile key={k} label={k.replace(/([A-Z])/g, ' $1')} value={v as number} />)}</ul></section>
      <section className="panel"><h2>Blocked chat</h2>
        {!data.blocked.length ? <p className="muted">Nothing blocked recently.</p> : <ul>{data.blocked.map((b: any, i: number) => <li key={i}><b>{b.name}</b>: {b.text} <span className="muted">({b.verdict})</span></li>)}</ul>}</section>
      <section className="panel"><h2>Recent server errors</h2>
        {!data.errors.length ? <p className="muted">No errors logged.</p> : <ul>{data.errors.map((e: any, i: number) => <li key={i} className="small"><span className="muted">{new Date(e.at).toLocaleTimeString()}</span> {e.message}</li>)}</ul>}</section>
    </>}
  </main></>;
}
