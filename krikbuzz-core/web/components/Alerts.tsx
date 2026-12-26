'use client';
import { useEffect, useState } from 'react';
import { pushSupported, enableWicketAlerts, disableWicketAlerts } from '../lib/push';
import type { useSession } from './Account';

// Explains exactly why alerts cannot be switched on, instead of a generic failure.
function blocker(): string {
  if (typeof window === 'undefined') return '';
  if (!window.isSecureContext) return 'Wicket alerts need a secure connection (HTTPS, or localhost).';
  if (!pushSupported()) return 'This browser does not support push notifications. On iPhone, add the app to your Home Screen first.';
  if (Notification.permission === 'denied') return 'Notifications are blocked for this site. Allow them in your browser settings, then reload.';
  return '';
}

export function Alerts({ session }: { session: ReturnType<typeof useSession> }) {
  const [on, setOn] = useState(false);
  const [note, setNote] = useState('');
  const [why, setWhy] = useState('');
  useEffect(() => { setWhy(blocker()); }, []);
  useEffect(() => { if (!why && session.value) navigator.serviceWorker.ready.then(r => r.pushManager.getSubscription()).then(s => setOn(!!s)).catch(() => {}); }, [session.value, why]);
  const toggle = async () => {
    setNote('');
    try { if (on) await disableWicketAlerts(session.call); else await enableWicketAlerts(session.call); setOn(!on); setNote(on ? 'Wicket alerts turned off.' : 'Wicket alerts are on.'); }
    catch (e) { setNote((e as Error).message); setWhy(blocker()); }
  };
  return <section className="panel"><h2>Wicket alerts</h2>
    {!session.value ? <p className="muted">Log in to get a notification when a wicket falls.</p>
      : why ? <p className="muted" role="status">{why}</p>
      : <p><button aria-pressed={on} onClick={toggle}>{on ? 'Turn off wicket alerts' : 'Get wicket alerts'}</button> <span role="status" className="muted small">{note}</span></p>}
  </section>;
}
