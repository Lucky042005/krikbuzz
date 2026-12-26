'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { listen, speak, stopSpeaking, recognitionSupported, speechSupported } from '../lib/voice';
import { mergeChat, type State, type Message } from '../lib/feed';
import type { useSession } from './Account';

type Props = { session: ReturnType<typeof useSession>; feed: State };
const M = '/api/matches/demo';

export function Predict({ session, feed, legal, part = 'predict' }: Props & { legal: number; part?: 'predict' | 'board' }) {
  const [open, setOpen] = useState<{ innings: number; over: number } | null>(null);
  const [mine, setMine] = useState<Record<string, string>>({});
  const [board, setBoard] = useState<any[] | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { session.call(`${M}/predictions/open`).then(setOpen).catch(() => setOpen(null)); }, [feed.lastSeq]);
  // Fetch on every (re)connect; live messages take over afterwards.
  useEffect(() => { session.call(`${M}/leaderboard`).then(d => setBoard(d.leaderboard)).catch(() => {}); }, [feed.status]);
  useEffect(() => { if (feed.board) setBoard(feed.board); }, [feed.board]);
  const key = open && `${session.value?.user.id}/${open.innings}/${open.over}`;
  const pick = async (bucket: string) => {
    try { await session.call(`${M}/predictions`, { ...open, bucket }); setMine(m => ({ ...m, [key!]: bucket })); setNote(`Locked in: ${bucket}`); }
    catch (e) { setNote((e as Error).message); }
  };
  return <>
    {part === 'predict' && <section className="panel">
      <h2>{open ? `Predict runs in over ${open.over + 1}, innings ${open.innings}` : 'Loading the next over…'}</h2>
      {open && <p className="muted">Closes at its first delivery{legal % 6 ? `, after ${6 - (legal % 6)} more legal ball(s)` : ''}. Exact 10 points, adjacent 3.</p>}
      {['0-5', '6-10', '11+'].map(b => <button key={b} aria-pressed={mine[key!] === b} disabled={!session.value || !open || !!mine[key!]} onClick={() => pick(b)}>{b} runs</button>)}
      <p role="status">{note}</p>
    </section>}
    {part === 'board' && <section className="panel">
      <h2>Leaderboard</h2>
      {!board ? <p>Loading…</p> : !board.length ? <p>No scored predictions yet.</p> : <div className="scroll"><table>
        <thead><tr><th>Fan</th><th>Rank</th><th>Points</th><th>Exact</th><th>Accuracy</th></tr></thead>
        <tbody>{board.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.rank}</td><td>{r.totalPoints}</td><td>{r.correctPredictions}</td><td>{r.accuracy}%</td></tr>)}</tbody>
      </table></div>}
    </section>}
  </>;
}

export function Chat({ session, feed }: Props) {
  const [loaded, setLoaded] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => { session.call(`${M}/chat`).then(d => setLoaded(l => mergeChat(l, d.messages))).catch(e => setError(e.message)); }, [feed.status]);
  useEffect(() => { if (feed.chat) setLoaded(l => mergeChat(l, feed.chat!)); }, [feed.chat]);
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const m = await session.call(`${M}/chat`, { text }); setLoaded(l => mergeChat(l, [m])); setText(''); setNote(m.moderation?.endsWith('FALLBACK') ? 'Sent. AI moderation is offline, so a basic filter was used.' : ''); }
    catch (x) { setError((x as Error).message); }
    setBusy(false);
  };
  return <section className="panel">
    <h2>Fan chat</h2>
    {!loaded.length && <p>No messages yet.</p>}
    <ul aria-live="polite" data-testid="chat">{loaded.map(m => <li key={m.id}><b>{m.name}</b>: {m.text}</li>)}</ul>
    {session.value && <form onSubmit={send}>
      <input aria-label="Message" value={text} onChange={e => setText(e.target.value)} maxLength={280} required />
      <button disabled={busy}>Send</button>
    </form>}
    {note && <p className="muted small" role="status">{note}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

export function Ask({ session }: Pick<Props, 'session'>) {
  const [question, setQuestion] = useState('');
  const [log, setLog] = useState<{ q: string; a: string }[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [canListen, setCanListen] = useState(false), [canSpeak, setCanSpeak] = useState(false);
  const mic = useRef<{ stop: () => void } | null>(null);
  const viaVoice = useRef(false);
  useEffect(() => {
    setCanListen(recognitionSupported()); setCanSpeak(speechSupported());
    return () => { mic.current?.stop(); stopSpeaking(); };
  }, []);
  const lang = typeof navigator === 'undefined' ? 'en-US' : navigator.language || 'en-US';
  const read = (text: string) => { if (!canSpeak) return; setSpeaking(true); speak(text, { lang, onEnd: () => setSpeaking(false) }); };
  const stopReading = () => { stopSpeaking(); setSpeaking(false); };
  const ask = async (q: string) => {
    setBusy(true); setError(''); setHeard(false); stopReading();
    try {
      const { answer } = await session.call(`${M}/ask`, { question: q });
      setLog(l => [{ q, a: answer }, ...l].slice(0, 10)); setQuestion('');
      if (viaVoice.current) read(answer);
    } catch (e) { setError((e as Error).message); }
    viaVoice.current = false; setBusy(false);
  };
  const toggleMic = () => {
    if (listening) { mic.current?.stop(); return; }
    setError(''); stopReading(); setListening(true);
    mic.current = listen({ lang, onText: t => { setQuestion(t); setHeard(true); viaVoice.current = true; },
      onError: m => m && setError(m), onEnd: () => setListening(false) });
  };
  return <section className="panel">
    <h2>Ask the Match</h2>
    <p className="muted">Answers come from the recorded match data only.</p>
    {['What is the score?', 'Who is the top scorer?', 'Who is the best bowler?', 'What happened in the last over?'].map(q =>
      <button key={q} disabled={!session.value || busy} onClick={() => ask(q)}>{q}</button>)}
    {session.value && <form onSubmit={e => { e.preventDefault(); ask(question); }}>
      <input aria-label="Your question" value={question} onChange={e => setQuestion(e.target.value)} maxLength={200} required />
      <button disabled={busy}>{busy ? 'Checking…' : 'Ask'}</button>
      <button type="button" aria-pressed={listening} disabled={!canListen || busy} onClick={toggleMic}>{listening ? '■ Stop listening' : '🎤 Ask by voice'}</button>
    </form>}
    <p role="status" data-testid="voice-status">
      {listening ? 'Listening… speak your question.' : busy ? 'Checking the match data…' : heard ? 'Heard your question. Edit it if needed, then press Ask.' : ''}
    </p>
    {!canListen && <p className="muted" data-testid="voice-unsupported">Voice input is not supported in this browser. Type your question instead.</p>}
    <details><summary>Voice and privacy</summary>
      <p className="muted">The microphone is used only while you are listening, and only after your browser asks permission. Krikbuzz never receives or stores audio, only the text you send. Your browser converts speech to text; in Chrome that is done by an online speech service, so the audio may leave your device.</p>
    </details>
    {speaking && <button onClick={stopReading}>■ Stop audio</button>}
    {error && <p role="alert" data-testid="ask-error">{error}</p>}
    <dl aria-live="polite" data-testid="answers">{log.map((x, i) => <div key={log.length - i}><dt className="muted">{x.q}</dt>
      <dd>{x.a} {canSpeak && <button aria-label={`Read aloud: ${x.a}`} onClick={() => read(x.a)}>🔊 {i === 0 ? 'Replay' : 'Read'}</button>}</dd></div>)}</dl>
  </section>;
}
