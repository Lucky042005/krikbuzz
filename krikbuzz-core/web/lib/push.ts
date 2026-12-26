const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Call only from a click: the permission prompt must follow an explicit user action.
export async function enableWicketAlerts(call: (path: string, body?: unknown) => Promise<any>) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser settings to get wicket alerts.');
  const { key } = await call('/api/notifications/public-key');
  const reg = await navigator.serviceWorker.ready;
  let sub;
  try { sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); }
  catch (e) { throw new Error(`Your browser's push service refused the subscription (${(e as Error).message}). Check that you are on HTTPS and online.`); }
  await call('/api/notifications/subscribe', { subscription: sub.toJSON() });
}
export async function disableWicketAlerts(call: (path: string, body?: unknown) => Promise<any>) {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (sub) { await call('/api/notifications/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
}
