# Groq setup and troubleshooting

## Setup
1. Create a key at console.groq.com and set `GROQ_API_KEY` in the backend environment only (host secret manager or an untracked `.env`). Never in `NEXT_PUBLIC_*` variables, source files, or Git.
2. Optional: `GROQ_MODEL` (default `openai/gpt-oss-20b`). Models are retired from time to time; check Groq's model list if you see "model unavailable".
3. Verify with a real request: `GROQ_API_KEY=... npm run groq:verify`. It prints PASS/FAIL for the connection, commentary, moderation and question understanding, and the model Groq reports using. Without a key it prints UNVERIFIED and exits 2.

## What the AI does (and cannot do)
- Commentary: after a ball is saved, a background worker asks for one line. The line is rejected if it contains numbers or claims a wicket, boundary, extras or run count the ball does not have; a fixed fallback line is used instead. Balls never wait for it.
- Chat moderation: obvious abuse and links are blocked by a word list without calling Groq. Other messages get ALLOW or BLOCK from the model. If Groq is down, slow, rate limited or replies unexpectedly, a deterministic word filter decides instead: normal messages ("hii", "Great shot!") pass, while profanity (including disguised forms like "f*ck"), threats, directed insults, links, email addresses and phone numbers, repeated-character or shouting spam and instructions aimed at the moderator get HTTP 422. Messages sent this way are stored as `APPROVED_FALLBACK` and the chat shows that AI moderation is offline. The filter cannot judge subtle hate speech or context, so fix the AI connection rather than relying on it.
- Ask the Match: common phrasings are answered by code with no AI. For other wording the model only picks a question category; every number comes from PostgreSQL. Anything uncovered is refused.

## Limits and safety
- `GROQ_MAX_RPM` caps this server's requests per minute. Commentary stops at 70% of it so moderation and questions still work. Several servers each have their own budget, so divide your plan's limit between them.
- On 429 the server pauses AI calls for the `retry-after` time (up to 2 minutes); 5xx and network errors are retried once; timeouts are not retried.
- The key is never logged or returned. Errors are logged as short reasons only. Admins can see the last error, request count and served model in the admin dashboard data (`/api/admin/overview`, field `ai`).

## Diagnosing "AI moderation unavailable"
Open the admin page and press **Test AI now**: it makes one real request and shows the exact error, the model and the response time. The admin overview also shows the last AI error. A reply like `ALLOW.` or `**Allow**` is accepted; a model that rejects `reasoning_effort` is retried without it.

## Troubleshooting
| Log or symptom | Cause and fix |
|---|---|
| `authentication failed: check GROQ_API_KEY` | Missing, mistyped or revoked key. Paused 5 minutes, then retried. |
| `model "..." is unavailable` | Retired or not enabled for your account. Change `GROQ_MODEL`. |
| `rate limit or quota reached` | Free-tier limits (requests or tokens per minute/day). Lower `GROQ_MAX_RPM` or upgrade. Commentary falls back meanwhile. |
| `request timed out` | Slow provider. Raise `AI_TIMEOUT_MS` (moderation waits on it). |
| Chat says "limited mode" | Groq unavailable; only short cricket cheers are accepted until it recovers. |
| All commentary says `fallback` | Check the admin `ai.lastError`; commentary for balls older than one minute always uses the fallback. |
