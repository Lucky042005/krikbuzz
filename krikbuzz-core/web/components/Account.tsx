'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { apiUrl } from '../lib/url';

export type Session = { token: string; user: { id: number; name: string } } | null;

export function useSession() {
  const [value, set] = useState<Session>(null);
  useEffect(() => { try { set(JSON.parse(sessionStorage.getItem('session') ?? 'null')); } catch {} }, []);
  const save = (s: Session) => { set(s); try { s ? sessionStorage.setItem('session', JSON.stringify(s)) : sessionStorage.removeItem('session'); } catch {} };

  // Sends a request with the token. An expired token signs the person out.
  const call = async (path: string, body?: unknown) => {
    const r = await fetch(apiUrl(path), { method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal: AbortSignal.timeout(12000),
      headers: value ? { authorization: `Bearer ${value.token}` } : {}, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && value) save(null);
    if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`);
    return data;
  };
  return { value, save, call };
}

export function Account({ session }: { session: ReturnType<typeof useSession> }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (session.value) return <p>Signed in as <b>{session.value.user.name}</b>{' '}
    <button onClick={() => session.call('/api/auth/logout', {}).catch(() => {}).finally(() => { setMode('login'); session.save(null); })}>Log out</button></p>;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError('');
    try { session.save(await session.call(`/api/auth/${mode}`, Object.fromEntries(new FormData(e.currentTarget)))); }
    catch (x) { setError((x as Error).message); }
    setBusy(false);
  };
  return <form className="panel" onSubmit={submit}>
    <h2>{mode === 'login' ? 'Log in' : 'Sign up'} to join in</h2>
    {mode === 'signup' && <input name="name" aria-label="Name" placeholder="Name" required maxLength={50} autoComplete="nickname" />}
    <input name="email" type="email" aria-label="Email" placeholder="Email" required autoComplete="email" />
    <input name="password" type="password" aria-label="Password" placeholder="Password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
    <button type="submit" disabled={busy}>{mode === 'login' ? 'Log in' : 'Create account'}</button>
    <button type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); }}>{mode === 'login' ? 'New here? Sign up' : 'I have an account'}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
