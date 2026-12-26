# Acceptance report (self-assessment, not an official evaluation)

Awarded points count only what was verified. "Verified" means run and observed, not just present in code.

| Area | Max | Awarded | Evidence | Main gap |
|---|---:|---:|---|---|
| Auth and roles | 10 | 9 | Automated tests: signup, login, logout, roles, login and signup limits, forged-header test | No password reset; headers not hardened with a library |
| Match simulator | 12 | 11 | Tests plus browser runs; chase ends at target; auto-resume after an admin stop | Only "bowled" dismissals |
| WebSocket and reconnect | 20 | 18 | 50-client and two-server tests (about 30-45 ms sampled delay, local); real-browser reconnect; Redis fan-out, outage fallback and recovery tested with a real redis-server | Never run on a public host; load tested only to 50 clients |
| Predictions and leaderboard | 15 | 14 | Tests for scoring, locking, duplicates; browser flow | No countdown timer; no history screen |
| Chat and moderation | 10 | 7 | Tests with a stand-in provider; browser flow with normal and abusive messages; deterministic fallback tested | Real Groq unverified; fallback cannot judge subtle abuse |
| AI features | 18 | 11 | Grounded answers tested; fallbacks tested | Real Groq unverified; commentary only ever seen as fallback |
| Engineering quality | 15 | 13 | 18 backend and 6 frontend tests, both type checks, unused-code lint, build, README; redesigned UI checked in a real browser at 5 widths with no overflow | No ESLint rules; tests not run in CI; no accessibility audit tool run |
| **Core** | **100** | **83** | | |
| Push notifications | 10 | 6 | Server flow tested with a stand-in push service; VAPID keys now created automatically and served (checked in a browser and by test) | No real browser subscription or notification seen |
| Offline app | 10 | 8 | Install check, offline reload and recovery in a real browser | Scorecard only |
| Voice Ask the Match | 10 | 7 | Flow tested with a stand-in recogniser; fallbacks in a real browser | Real speech and audio untested |
| **Bonus** | **30** | **21** | | Redis and fan extras not built |
| **Total** | **130** | **104** | | |

Added in the latest release: UI redesign (scoreboard, navigation, skeletons, admin dashboard). Not done: ESLint rules, real Groq, HTTPS host, real push display, extra fan features. Added this release: Redis fan-out, projected score and runs/balls remaining, README, lint script.
