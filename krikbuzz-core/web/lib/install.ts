'use client';
import { useEffect, useState } from 'react';

// The browser fires `beforeinstallprompt` once, early, so it is captured here and shared with whoever renders the button.
let deferred: any = null, installed = false;
const subscribers = new Set<() => void>();
const tell = () => subscribers.forEach(f => f());
if (typeof window !== 'undefined') {
  installed = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; tell(); });
  addEventListener('appinstalled', () => { installed = true; deferred = null; tell(); });
}
export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick(n => n + 1); subscribers.add(f); return () => { subscribers.delete(f); }; }, []);
  return {
    canInstall: !!deferred && !installed,
    install: async () => { const e = deferred; deferred = null; tell(); try { await e?.prompt(); } catch {} },
  };
}
