# Krikbuzz Live

Real-time cricket match centre: live scoreboard and ball feed, predictions and leaderboard, fan chat with AI moderation, AI commentary, "Ask the Match" (typed and voice), innings summaries, offline app mode, wicket push alerts and an admin dashboard. A demo match (`demo`) is simulated continuously.

**Honest status:** see `ACCEPTANCE.md`. Real Groq, real push display, real speech and a public HTTPS deployment have not been verified yet.

## Architecture
- `*.ts` in the project root: Node 22 API (plain `http`, `ws`, `pg`). Node strips types itself, so there is no build step: `node --experimental-strip-types server.ts`.
- `web/`: Next.js app (React, plain CSS). It calls the API directly, so set `WEB_ORIGIN` (API) and `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL` (web).
- PostgreSQL is the source of truth. Every ball has a per-match sequence number; clients reconnect with `?since=<last seq>` and the server replays from the database in order, so nothing is missed or repeated.
- Live events (ball, chat, leaderboard, commentary, wicket) go to all API servers through Redis pub/sub when `REDIS_URL` is set and reachable, otherwise through PostgreSQL `LISTEN/NOTIFY`. Check `/api/admin/overview` field `bus` for the mode actually in use. Redis messages are fire-and-forget; balls self-heal from the database on the next event or reconnect.
- Only one server simulates the match at a time (a PostgreSQL advisory lock).
- AI (Groq, server side only): commentary after each ball is saved, chat moderation, and a question-category picker for Ask the Match. Every number in an answer comes from SQL. See `GROQ.md`.

## Run locally on Windows
1. Install Node 22.6 or newer, PostgreSQL 16 (pgAdmin or `psql`), and optionally Redis (use Memurai, WSL, or Docker `docker run -p 6379:6379 redis:7`).
2. Create a database: `CREATE USER kb PASSWORD 'kb'; CREATE DATABASE krikbuzz OWNER kb;`
3. In PowerShell, in the project folder: `copy .env.example .env`, edit it, then set the variables in your session (the server reads the environment, not `.env`): `$env:DATABASE_URL="postgres://kb:kb@localhost/krikbuzz"; $env:JWT_SECRET="<32+ random characters>"`.
4. `npm install`, then `npm start` (tables are created and upgraded automatically; data is never dropped).
5. Create an admin: `$env:ADMIN_EMAIL="you@example.com"; $env:ADMIN_PASSWORD="<long password>"; npm run create-admin`.
6. Web app: `cd web`, `npm install`, `npm run build`, `npm start`, open http://localhost:3000 (admin page: /admin).

## Environment variables
See `.env.example`. Required: `DATABASE_URL`, `JWT_SECRET`. Optional: `REDIS_URL`, `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_MAX_RPM`, `AI_TIMEOUT_MS`, `VAPID_*`, `WEB_ORIGIN`, `TRUST_PROXY`, `SIGNUP_LIMIT`, `TICK_MS` (ball interval, default 2500).

## Install button, push and chat fallback
The Install button appears in the header only when the browser reports the app as installable. Push needs HTTPS (or localhost) and a browser with Push support; VAPID keys are generated automatically unless you set `VAPID_*`. If Groq is unreachable, chat falls back to a deterministic word filter and says so.

## Redis
Set `REDIS_URL=redis://localhost:6379`. If Redis is down, events fall back to PostgreSQL automatically and return to Redis when it recovers (the admin overview shows the current mode). Never put credentials in logs; the URL is redacted in error output.

## API (JSON; send `Authorization: Bearer <token>` where marked *)
`GET /api/health` · `POST /api/auth/signup|login` · `POST /api/auth/logout*` · `GET /api/matches?page&limit&status` · `GET /api/matches/:id` · `GET /api/matches/:id/balls?since=` · `GET /api/matches/:id/scorecard?limit&before` · `GET /api/matches/:id/predictions/open` · `POST /api/matches/:id/predictions*` · `GET /api/matches/:id/leaderboard` · `GET|POST /api/matches/:id/chat` (POST*) · `POST /api/matches/:id/ask*` · `GET /api/matches/:id/summaries` · `POST /api/matches/:id/simulate` (admin) · `GET /api/notifications*`, `POST /api/notifications/subscribe|unsubscribe*`, `GET /api/notifications/public-key` · `GET /api/admin/overview`, `POST /api/admin/simulator` (admin). WebSocket: `/ws?matchId=demo&since=<seq>` sends `ball`, `commentary`, `chat`, `leaderboard` messages.

## Tests and checks
`npm test` (needs `DATABASE_URL` for a **test** database, and `redis-server` on the PATH for the Redis test) · `npm run typecheck` · `npm run lint` · `npm run groq:verify` (real Groq, needs a key). In `web/`: `npm test`, `npm run typecheck`, `npm run build`.

## Deploy, HTTPS and push
See `DEPLOY.md` (untested sample Caddy config) and `PWA_AND_PUSH.md`.

## Troubleshooting
- Chat says AI moderation is unavailable: see `GROQ.md`; check `/api/admin/overview` field `ai`.
- "JWT_SECRET must be at least 32 characters": set it in the environment of the process.
- Page stuck on "Reconnecting": check `NEXT_PUBLIC_WS_URL` and that `WEB_ORIGIN` includes the web address.
- Windows: `npm install` problems with native modules can be avoided with `--ignore-scripts`; bcrypt 6 ships prebuilt binaries.
