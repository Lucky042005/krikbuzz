export type Ball = { seq: number; innings: number; over: number; ballNumber: number; batterRuns: number; extras: number; totalRuns: number;
  extraType: string | null; isWicket: boolean; strikerName: string; bowlerName: string; commentary?: string };
export type Status = 'connecting' | 'live' | 'reconnecting';
export type State = { balls: Ball[]; lastSeq: number; status: Status; chat?: Message[]; board?: any[] };
export type Message = { id: number; name: string; text: string };

// Merges by id, so a message arriving by both REST and WebSocket shows once.
export const mergeChat = (a: Message[], b: Message[]) => [...new Map([...a, ...b].map(m => [m.id, m])).values()].sort((x, y) => x.id - y.id).slice(-50);

// Returns the next state, or 'gap' if a ball was skipped and must be replayed.
export function reduce(s: State, e: any): State | 'gap' {
  if (e.type === 'ball') {
    if (e.seq <= s.lastSeq) return s;
    if (e.seq !== s.lastSeq + 1) return 'gap';
    return { ...s, lastSeq: e.seq, balls: [...s.balls, { ...e.data, seq: e.seq }].slice(-60) };
  }
  if (e.type === 'commentary')
    return { ...s, balls: s.balls.map(b => b.seq === e.ballSeq ? { ...b, commentary: e.data.commentary } : b) };
  if (e.type === 'chat') return { ...s, chat: mergeChat(s.chat ?? [], [e.data]) };
  if (e.type === 'leaderboard') return { ...s, board: e.data };
  return s;
}

export const requiredRate = (target: number | null, total: number, legal: number) =>
  target === null || total >= target || legal >= 120 ? null : +(((target - total) * 6) / (120 - legal)).toFixed(2);

export function connectFeed(o: { wsUrl: string; since: number; onChange: (s: State) => void; getBalls: (since: number) => Promise<Ball[]>;
  Socket?: any; delay?: (attempt: number) => number; silenceMs?: number }) {
  const Socket = o.Socket ?? WebSocket;
  const delay = o.delay ?? (n => Math.min(10000, 500 * 2 ** n) * (0.5 + Math.random() / 2));
  let state: State = { balls: [], lastSeq: o.since, status: 'connecting' };
  let ws: any, retry: any, watchdog: any, attempt = 0, stopped = false;
  const set = (next: State) => { state = next; o.onChange(state); };

  const drop = () => {
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    ws.close(); ws = null;
    clearTimeout(watchdog);
    if (stopped) return;
    set({ ...state, status: 'reconnecting' });
    retry = setTimeout(open, delay(attempt++));
  };
  // A dead network may never fire "close", so silence also counts as a disconnect.
  const watch = () => { clearTimeout(watchdog); watchdog = setTimeout(drop, o.silenceMs ?? 10000); };

  // Commentary events sent while we were away are read back over REST.
  const patch = async () => {
    const missing = state.balls.find(b => !b.commentary);
    if (!missing) return;
    const fresh = new Map((await o.getBalls(missing.seq - 1)).map(b => [b.seq, b.commentary]));
    set({ ...state, balls: state.balls.map(b => ({ ...b, commentary: b.commentary ?? fresh.get(b.seq) })) });
  };

  function open() {
    ws = new Socket(`${o.wsUrl}/ws?matchId=demo&since=${state.lastSeq}`);
    watch();
    ws.onopen = () => { attempt = 0; set({ ...state, status: 'live' }); patch().catch(() => {}); };
    ws.onmessage = (m: { data: unknown }) => {
      watch();
      let next: State | 'gap';
      try { next = reduce(state, JSON.parse(String(m.data))); } catch { return; }
      if (next === 'gap') drop(); else if (next !== state) set(next);
    };
    ws.onclose = ws.onerror = drop;
  }
  open();
  return { drop, stop: () => { stopped = true; clearTimeout(retry); drop(); } };
}
