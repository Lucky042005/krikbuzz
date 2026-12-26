'use client';
import { useEffect } from 'react';
import '../lib/install';

// Registers the service worker (production builds only). The Install button lives in the site header.
export function Pwa() {
  useEffect(() => { if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => {}); }, []);
  return null;
}
