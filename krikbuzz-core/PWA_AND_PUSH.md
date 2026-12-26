# Offline app and wicket notifications

## Requirements
- **HTTPS** is required for service workers and push (`http://localhost` is the only exception). Deploy both the web app and the API behind HTTPS; use a `wss://` URL for `NEXT_PUBLIC_WS_URL`.
- The service worker is registered only in production builds (`npm run build && npm start`), not `npm run dev`.
- Push needs a browser with Push API support (Chrome, Edge, Firefox, Safari 16.4+). On iPhone it works only after "Add to Home Screen". Browsers that block notifications show a message and nothing else changes.

## Setup
VAPID keys are created automatically the first time the server starts and stored in the database (shared by all servers), so alerts work out of the box. For production, set your own keys so the private key is not in database backups:
1. Generate keys once: `node -e "console.log(require('web-push').generateVAPIDKeys())"`.
2. Backend env: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` address you own). Without keys, alerts are off and the app works normally.
3. Subscriptions are accepted only from real push services (FCM, Mozilla, Apple, Windows). `PUSH_ALLOWED_HOSTS` overrides this list and is for tests only.

## Behaviour
- The permission prompt appears only after a signed-in user clicks "Get wicket alerts".
- Each wicket is sent once, even with several servers: a database row claims the ball first. Delivery is at most once, so a server crash mid-send can lose that alert.
- The scorecard is cached in the browser (localStorage) each time it loads; the service worker caches the app shell and scripts. Offline, the page shows an OFFLINE badge and the time of the cached data.
