# Deployment (HTTPS) - not yet tested on a real host

1. Provision PostgreSQL (managed is best) and a Linux server with Node 22. Back up the database before every upgrade; tables are only ever added to.
2. Backend: copy `.env.example` to `.env` (never commit it), set `DATABASE_URL`, `JWT_SECRET` (32+ random chars), `WEB_ORIGIN=https://<web domain>`, `TRUST_PROXY=1` (Caddy replaces any client-sent forwarded address), `GROQ_API_KEY`, `VAPID_*`. Run `npm install`, then `npm start` under a process manager. Create the first admin with `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin`.
3. Web: in `web/`, set `NEXT_PUBLIC_API_URL=https://<api domain>` and `NEXT_PUBLIC_WS_URL=wss://<api domain>`, then `npm install && npm run build && npm start`. These are baked in at build time.
4. HTTPS: use the sample `Caddyfile` (set `WEB_DOMAIN`, `API_DOMAIN`).
5. Run several API servers for more capacity: they share events through PostgreSQL `LISTEN/NOTIFY` (tested with two servers). **Redis is not implemented.**
6. Check after deploying: `GET https://<api domain>/api/health`, `npm run groq:verify` on the server, the 50-client test against a staging database, and the push test in desktop Chrome (see `PWA_AND_PUSH.md`).
