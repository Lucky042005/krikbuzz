'use client';
import { useEffect, useRef, useState } from 'react';
import { connectFeed, type State } from './feed';
import { apiUrl } from './url';

export async function api(path: string) {
  const r = await fetch(apiUrl(`/api/matches/demo${path}`), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Request failed (${r.status})`);
  return r.json();
}

export function useMatch() {
  const [feed, setFeed] = useState<State>({ balls: [], lastSeq: 0, status: 'connecting' });
  const [card, setCard] = useState<any>(null);
  const [error, setError] = useState('');
  const [cardAt, setCardAt] = useState<number | null>(null);
  const [online, setOnline] = useState(true);
  const [stale, setStale] = useState(false);
  const busy = useRef(false), again = useRef(false);

  useEffect(() => {
    let stopped = false, conn: ReturnType<typeof connectFeed> | undefined, timer: any;
    const start = async () => {
      try {
        const match = await api('');
        if (stopped) return;
        conn = connectFeed({ wsUrl: process.env.NEXT_PUBLIC_WS_URL ?? `ws://${location.hostname}:4000`,
          since: Math.max(0, match.lastSeq - 30), onChange: setFeed, getBalls: async s => (await api(`/balls?since=${s}`)).balls });
      } catch (e) { setError((e as Error).message); timer = setTimeout(start, 3000); }
    };
    start();
    try { const c = JSON.parse(localStorage.getItem('card') ?? 'null'); if (c?.data) { setCard(c.data); setCardAt(c.at); setStale(true); } } catch {}
    setOnline(navigator.onLine);
    const offline = () => { setOnline(false); conn?.drop(); }, back = () => setOnline(true);
    addEventListener('offline', offline); addEventListener('online', back);
    return () => { stopped = true; clearTimeout(timer); conn?.stop(); removeEventListener('offline', offline); removeEventListener('online', back); };
  }, []);

  // The score always comes from the backend. One request at a time, repeated if balls arrived meanwhile.
  useEffect(() => {
    const load = async () => {
      if (busy.current) { again.current = true; return; }
      busy.current = true;
      do {
        again.current = false;
        try {
          const data = await api('/scorecard'), at = Date.now();
          setCard(data); setCardAt(at); setStale(false); setError('');
          try { localStorage.setItem('card', JSON.stringify({ data, at })); } catch {}
        } catch (e) { setStale(true); setError((e as Error).message); }
      } while (again.current);
      busy.current = false;
    };
    load();
  }, [feed.lastSeq, feed.status, online]);

  return { feed, card, error, cardAt, offline: !online || stale };
}
