# Release verification · 27 December 2026

[Public site](https://krikbuzz-live-production-55d0c841.up.railway.app) · [GitHub main](https://github.com/KSiraswa/krikbuzz-live) · [Tested server commit](https://github.com/KSiraswa/krikbuzz-live/commit/4434c919a2c5519ce6791f70f1ff63936d0e933e)

## Handoff and database

The working tree was clean at `953168f` and matched GitHub. That commit already extended the CLI transaction wait. A read-only reproduction against the configured pooled Neon endpoint isolated the problem.

| Check | Observation |
| --- | --- |
| Simple connectivity | `npm run db:check --prefix backend` passed both checks. |
| Previous transaction settings | Prisma P2028 during transaction acquisition after 2,077 ms, before the first account query. |
| Revised settings | Serializable transaction acquired after 2,288 ms and completed after 6,327 ms, read-only. The first-Admin script allows 15 seconds each for acquisition and execution. Shared Prisma acquisition now also allows 15 seconds. |
| Account checks | One non-example registration matched the normalized lookup. Zero Admins at verification. The operator must independently confirm ownership. No role changes were made on Neon. |
| Permissions and role mapping | SELECT and role UPDATE privileges present. Row security inactive for the connection. PostgreSQL USER maps to FAN and ADMIN maps to ADMIN. |
| Schema | All seven completed migration checksums matched the repository, including `20261227120000_fan_predictions`. Prisma `db:status` independently reported up to date. |
| Fixture | The initial production inventory had no custom teams, players or fixtures. No production seed was run. The public looping replay uses DemoStream. |

A successful query can coexist with a transaction acquisition timeout. The reproduction establishes a timing failure. It does not identify which part of network, pool or database startup consumed the time. Errors now distinguish start timeout, closed transaction, permissions, schema and conflicts without printing driver messages.

## Local verification

| Command | Scope | Result |
| --- | --- | --- |
| `npm run build` | Prisma Client and Vite production assets with service worker | Passed |
| `npm test` | ESLint, 9 frontend, 58 backend, 4 release tests | **71/71 passed** |
| `npm run test:browser` | Installed Chrome, production bundle, disposable PostgreSQL, 1366×800 and 320×720 | Passed |
| `node scripts/local-demo.js` | Loopback rehearsal with isolated database and demo seed | Readiness 200 |
| Secret and file review | Tracked and proposed files checked for local secret values, key formats and environment files | No matches, backend/.env ignored |

- **Roles and scoring** — Signup, login, revocation, protected routes, Fan dashboard and history, Admin dashboard, manual score, correction and two simultaneous browser contexts passed. A six appeared in the Fan answer and reverted to zero after undo. Scoring tests cover innings changes, results, wickets, legal balls and stale revisions.
- **Fan features** — Tests cover free predictions, locking, settlement, quiz, leaderboard, moderated chat, rate limits, commentary and report reconstruction.
- **AI** — Tests cover question paraphrases, player ambiguity and absence, innings totals, highlight ranking, scoring corrections, commentary failure isolation and mocked Gemini behavior. Voice transcript and microphone denial used a browser test double.
- **PWA** — Chrome reported no installability errors on the compiled app and the public site. Local offline scorecard reload, reconnect, cache exclusions and logout clearing passed. No persistent app installation was performed.
- **Fixture** — Two isolated seed passes produced exactly two teams, 22 players and one T10 match. Each XI has 11 players. Emerald bats first with Aarav Sharma and Rohan Kulkarni facing Deepak Hooda. Conflicts on an occupied team code or a changed setup abort safely.
- **Alerts** — Local VAPID settings were present. Automated tests exercised opted-in notifications, deduplication, missed ticks and revocation using a substitute push transport. Physical device delivery remains unverified.

## Railway and performance

Railway reported successful deployment through the GitHub commit status for `4434c919a2c5519ce6791f70f1ff63936d0e933e`. The running application returned that full SHA in `X-Release`. The homepage, liveness, readiness, manifest and service worker returned 200. Anonymous access to matches returned 401. The public WebSocket accepted the TLS connection and closed a missing-token request with 1008. Readiness probes core tables. Separately, the QA session was visible on the configured Neon database.

The original local benchmark used 50 distinct authenticated Fans and a ten-ball window crossing the recording boundary. The local workspace harness was `dist/audit/load.cjs` (ignored). The tracked suite also exercises 50 sockets in a shorter window. The [hosted script](scripts/hosted-load-check.js) uses one QA Fan per run and measures independent connections to the demo. This is a short functional load check. No sustained throughput or capacity limit was measured.

| Run | Concurrent clients | Balls × clients | Received | Missing / duplicate / out of order | Median / P95 / max |
| --- | --- | --- | --- | --- | --- |
| Local, 50 distinct users | 50 | 10 × 50 | 500/500 | 0 / 0 / 0 | 80 / 118 / 119 ms from scheduled delivery |
| Railway, one Fan session | 50 | 10 × 50 | 500/500 | 0 / 0 / 0 | 253 / 259 / 287 ms ping round trip |

**Reconnect** succeeded on both runs. Local scheduled latency and hosted network round-trip time measure different things. Hosted fan-out spread from the first observed copy per ball was 2 / 11 / 27 ms (median / P95 / maximum).

### Timing and recovery details

- **Local** — Sequences 127–136 crossed a recording boundary. Minimum delay was 13 ms. Rejoining after 136 returned 137–139, acknowledged 139 and received 140 live. HTTP replay, latest score and the other 49 clients agreed. The shorter automated check also received 150/150.
- **Railway first attempt** — A simultaneous connection attempt ended with a generic error before producing metrics. The failure stage was not captured. Do not claim a successful simultaneous connection burst.
- **Railway approved retry** — Five connections at a time authenticated by first frame. All 50 were open for sequences 10355–10364. A reconnect after 10364 replayed 10365–10367 before acknowledgement, matching HTTP history, and 10368 arrived live. Maximum observed gap was 2,042 ms on a two-second schedule. All 50 ping samples returned. Each attempt created one persistent QA Fan and both sessions were verified revoked. Neither run modified a score or seeded a fixture.
- **Clock caveat** — Hosted receive time minus scheduled demo time gave −14 / 46 / 77 / 88 ms (minimum / median / P95 / maximum). Manual advances remained zero. The negative sample shows that cross-machine timestamps cannot establish one-way latency here. Use the ping and relative arrival measurements instead.

## Limits

The runtime reported no public push key. Local Gemini and Redis were unset. Live Gemini, multi-replica Redis, physical microphone capture, device installation and end-to-end push delivery were not demonstrated. Chrome tested voice success and denial with a substitute recognizer. The private Railway replica settings and usage allowance were unavailable. See [deployment notes](DEPLOYMENT.md) for capacity checks. No plan, credentials, migrations or hosting settings were changed.
