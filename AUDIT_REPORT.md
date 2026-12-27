# Krikbuzz Live — Verification & Audit Report

**Repository:** `KSiraswa/krikbuzz-live` (`main`)
**Public Production URL:** `https://krikbuzz-live-production-55d0c841.up.railway.app`
**Neon Database Project:** `silent-tree-89738070` / branch `br-super-sky-bsgw4yxg` / `neondb` (`ep-long-truth-bsgylvnr`, 6-hour recovery window)
**Verified Deployed Commit:** `afe3aa4216b266494ea648be510319cd571c7c4b` (`afe3aa4`, *(docs updated afterwards)*)

---

## 1. Executive Summary & Remediation Status

All P1 fixes and approved P2 improvements have been implemented and verified locally against isolated PostgreSQL instances (`@electric-sql/pglite`) and headless Chromium (`playwright-core`).

### P1 Fixes Implemented & Verified
1. **Stale error clearing:** `FanRoom.jsx` clears stale quiz/room errors upon successful `load()`; `FanDashboard.jsx` clears stale team errors and retries `loadTeams()` cleanly on successful match-centre recovery.
2. **UI `/ask` fallback + optional Gemini integration:** `MatchAssistant.jsx`, `MatchReport.jsx`, `LiveScore.jsx`, `backend/gemini.js` (`resolveWithFallback`), and `backend/room.js` connect Ask AI to `POST /api/matches/:id/ask` for `unclassified` queries while preserving local TF-IDF stats (`matchInsights.js`) as the default.
3. **Clear AI status separation:** Status badges (`Local stats`, `Gemini fallback`, `Grounded answer`, `Unsupported question`, `AI service unavailable`, `Checking`) distinguish valid local answers, optional Gemini answers, out-of-scope queries, and missing/unreachable AI keys without fabricating data.
4. **Improved NLU & player queries:** `questionModel.js` adds safe paraphrases/synonyms (`match recap`, `what is the run rate`, `current batting partnership`, `previous delivery`, `who is winning`, etc.) without degrading intent margins. `matchPlayers()` in `matchInsights.js` handles full names, unambiguous single-token first-name/surname queries, multi-player disambiguation prompts, and strict absent-player refusal (never falling back to team totals).
5. **PWA notifications & icon fix:** `frontend/sw.js` uses `/icon-192.png` for push icon/badge and updates `notificationclick` to focus/navigate an existing same-origin authenticated window before falling back to `clients.openWindow`.
6. **Regression suite expanded:** Updated/added unit and integration tests in `frontend/test/matchInsights.test.js`, `backend/test/gemini.test.js`, `backend/test/room.test.js`, `backend/test/alerts.test.js`, `backend/test/seed.test.js`, and `scripts/browser-check.js`.

### P2 Edge Cases Resolved
- **Missed demo wicket ticks (`backend/live.js`):** `tick()` iterates over missed demo deliveries between prior and current versions (bounded at 20 balls) so wicket push alerts fire reliably.
- **Report deduplication (`backend/room.js`, `match-reports.js`, `score-routes.js`):** `room.sharedReport()` coalesces concurrent in-flight report computations and invalidates cleanly on score/undo commits.
- **Partial-over & UNDO prediction consistency (`backend/quiz.js`):** `overBracket()` returns `"VOID"` when an innings ends before the predicted over finishes; `settlePredictions()` coalesces concurrent requests via `WeakMap` and performs grouped updates inside `$transaction`.
- **Network & CLI Transaction Resilience:** `first-admin.js` and `seed-demo.js` set explicit `maxWait: 15000` on `Serializable` transactions so cold Neon `-pooler` starts do not fail at Prisma's `2000 ms` default `maxWait` (`P2028`), while `formatSetupError()` reports safe error codes (`P2028`/`P2034`/`P1001`) without leaking database URLs. Auto-retries and stale error state clearing are verified on dashboard/fan room reloads.

---

## 2. Database, Stack & Environment Truth Table

Previously identified documentation mismatches have been corrected across all markdown docs:

| Component | Verified Reality in Codebase |
| --- | --- |
| **Neon Migrations** | **7/7 migrations applied** (`20261227120000_fan_predictions` is already applied on `neondb`; `db:status` reports up to date). |
| **Automated Test Database** | Isolated in-process PostgreSQL via **`@electric-sql/pglite`** (`PGLiteSocketServer`), **not** SQLite. |
| **Offline Scorecard Cache** | Tab-scoped non-PII JSON in **`sessionStorage`** (`frontend/src/offline.js`), **not** `localStorage`. |
| **Security Headers** | Custom Express middleware in **`backend/production.js`** (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), **not** `helmet`. |
| **Pub/Sub Relay Client** | Optional **`ioredis`** client (`backend/relay.js`), **not** `@upstash/redis`. |
| **Demo Seed Data (`seed:demo`)** | `backend/scripts/seed-demo.js` tested against PGlite (`seed.test.js`); live Neon check (`db:check` OK, `db:status` 7/7) confirms `5` Fan users (`1` non-test registered user + `4` QA verification accounts), `0` Admins, `0` Teams, `0` Matches (not seeded yet pending authorization). |
| **Optional Gemini Key** | `GEMINI_API_KEY` not configured in local `.env`; mock fallback tests pass (`gemini.test.js`), **live Gemini API unverified without key**. |
| **Optional VAPID Web Push** | Local VAPID keypair generated safely into git-ignored `backend/.env` (never committed or printed); mock subscription tests pass (`alerts.test.js`), **live HTTPS browser delivery unverified pending public deploy**. |
| **Optional Redis Relay** | `REDIS_URL` unset; deploy single-instance initially; **real multi-instance Redis unverified live**. |

---

## 3. Verified Build, Test, Audit & Probe Evidence

All checks below ran after source code changes:

| Check | Command | Observed Result |
| --- | --- | --- |
| **Production Build** | `npm run build` | Exit `0` — Prisma Client generated; Vite built `frontend/dist`. |
| **Full Automated Suite** | `npm test` | Exit `0` — **68/68 passed** (`0` ESLint errors, `9/9` frontend unit, `55/55` backend tests on PGlite, `4/4` release tests). |
| **Browser Check** | `npm run test:browser` | Exit `0` — Passed at desktop (`1280×900`) and mobile (`390×844`) viewports against compiled production server. |
| **Dependency Audit** | `npm audit` (`.`, `backend`, `frontend`) | Exit `0` — **0 vulnerabilities** reported across all three workspaces. |
| **Extra Security & API Probe** | `node dist/audit/extra.cjs` | Exit `0` (`EXTRA=0`) — Auth 401/403, WS bad token `1008`, chat rate limit (`429`), NB moderation (`422`), absent/single-token AI Q&A, 131 demo balls (`0` failures). |
| **AI Failure Isolation Probe** | `node dist/audit/localmodel.cjs` | Exit `0` (`LOCAL=0`) — Scoring & reports keep returning `200` when commentary throws in disposable server process. |
| **UI Accessibility & PWA Probe** | `node dist/audit/ui.cjs` | Exit `0` (`UI=0`) — Keyboard flow, `[0,0,0,0]` overflow across tabs, 3 highlights matching commentary, voice button `1`, SW/manifest valid, offline scorecard reload `true`. |
| **Restart & Dual-Process Probe** | `node dist/audit/restart.cjs` | Exit `0` (`RESTART=0`) — Identical manual, demo, and chat state restored after server restart; dual-process DB continuity verified. |
| **50-User Concurrent WS Load** | `node dist/audit/load.cjs` | Exit `0` (`LOAD=0`) — **50** clients, **500/500** expected deliveries received, **0** missing, **0** duplicates, **0** out-of-order; latency min **28 ms**, median **70 ms**, P95 **111 ms**, max **113 ms**; reconnect replay `equal:true, scoreAgrees:true`. |

---

## 4. Live Hosted Verification & Remaining Manual Gates

### Verified Live on Railway (`https://krikbuzz-live-production-55d0c841.up.railway.app`)
- HTTP `/`, `/api/health`, `/api/ready`, `/manifest.webmanifest`, `/sw.js` all `200 OK` (`server: railway-hikari`, bundle `/assets/index-2cozo9Ji.js`).
- Auth & RBAC (`signup` `201`, `login` `200`, `logout` `204` -> `401`, Fan blocked from Admin routes `403`), live WSS + `?since=` reconnect replay (`SUBSCRIBED:6090` -> `ball:6095`), live score ticks, Quiz & Over prediction automatic settlement (`OVER:47:2:7`), Fan chat moderation (`422` block / `201` accept), Ask AI (local + single-player `Ravi` + absent `Sachin`), 3 highlights, Voice mic button, Service Worker + Offline scorecard reload & recovery, and mobile (`390×844`) `0` horizontal overflow all verified live.
- Production `GET /api/teams`, `/players`, `/matches` currently show `0` custom teams/players/fixtures (`demo` only); optional `VAPID_*` (`alerts.hasPublicKey: false`) and `GEMINI_API_KEY` are unset on Railway.

### Remaining External / Manual Gates
1. **First Admin Promotion:** Local Neon connectivity (`db:check` & `db:status` `7/7`), permissions (`neondb_owner` `SELECT`/`UPDATE`), enum (`USER`/`ADMIN`), and `first-admin.js` cold-Neon `maxWait: 15000` fix are all verified (`0` Admins, `1` non-test registered account present). Run interactively: `npm run admin:first --prefix backend`.
2. **Production Neon Demo Seed Approval:** Approve running `npm run seed:demo --prefix backend` against Neon if you want `Emerald Strikers` vs `Crimson Royals` seeded into production.
3. **Controlled Hosted Load-Test Approval:** Run `node scripts/hosted-load-check.js https://krikbuzz-live-production-55d0c841.up.railway.app` once authorized.
4. **Final Competition Submission:** Explicit user confirmation before submitting.
