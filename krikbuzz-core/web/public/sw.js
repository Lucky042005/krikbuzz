const CACHE = 'kb-v1';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png'];
// Scorecard data is cached by the app itself (localStorage); this worker keeps the shell and its scripts.
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  const html = await (await fetch('/', { cache: 'reload' })).text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\\ )]+/g) ?? [])];
  await cache.addAll([...SHELL, ...assets]);
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { if (r.ok) caches.open(CACHE).then(c => c.put('/', r.clone())); return r; })
      .catch(() => caches.match('/').then(r => r ?? new Response('Offline', { status: 503 }))));
  } else if (url.pathname.startsWith('/_next/static/') || SHELL.includes(url.pathname)) {
    e.respondWith(caches.match(e.request).then(hit => hit ?? fetch(e.request).then(r => {
      if (r.ok) caches.open(CACHE).then(c => c.put(e.request, r.clone())); return r; })));
  }
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title ?? 'Krikbuzz Live', { body: d.body ?? '', tag: d.tag, data: { url: d.url ?? '/' }, icon: '/icon-192.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(w => w[0] ? w[0].focus() : self.clients.openWindow(e.notification.data.url)));
});
