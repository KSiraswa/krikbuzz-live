# Krikbuzz Live — System Architecture

## 1. High-Level Overview

Krikbuzz Live is a single-origin, real-time cricket match centre combining a React 19 + Vite SPA with a Node.js 24 + Express 5 backend, Prisma 7 ORM, Neon PostgreSQL, WebSockets (`ws`), optional Redis Pub/Sub relay (`ioredis`), Web Push (`web-push`), and local-first AI/ML pipelines.

```mermaid
flowchart LR
  Browser["React 19 SPA + Service Worker + SpeechRecognition"] -->|HTTPS /api/*| Express["Express 5 Server"]
  Browser -->|WSS /ws & /api/live| WS["WebSocket Server (ws)"]
  Express --> Auth["JWT + AuthSession Guard"]
  Express --> Scoring["Scoring Engine + Match Setup"]
  Express --> Room["Match Room: Demo, Chat, Predictions, Quiz, Ask"]
  Express --> Alerts["VAPID Web Push (Optional)"]
  Room --> LocalAI["Local AI: Naive Bayes, Nearest-Example, TF-IDF + k-NN"]
  Room -.->|Optional GEMINI_API_KEY| Gemini["Gemini API Fallback (3.5s timeout)"]
  Scoring --> PG["Neon PostgreSQL (PrismaNeon)"]
  Auth --> PG
  Room --> PG
  WS <-->|Optional REDIS_URL| Redis["Redis Pub/Sub Relay"]
```

## 2. Layer Responsibilities

| Layer | Key Files | Responsibilities |
| --- | --- | --- |
| **Frontend SPA** | `frontend/src/AuthApp.jsx`, `Cricket.jsx`, `FanDashboard.jsx`, `LiveScore.jsx`, `FanRoom.jsx`, `MatchReport.jsx`, `MatchAssistant.jsx` | Role-aware UI routes (`/`, `/history`, `/teams`, `/players`, `/matches`, `/admin`, `/matches/:id/live\|scorecard\|commentary\|insights`), optimistic UI states, live WS sync + polling fallback, offline scorecard recovery (`offline.js`), local AI + `/ask` fallback integration. |
| **PWA & Offline** | `frontend/sw.js`, `frontend/vite.config.js`, `frontend/public/manifest.webmanifest` | Fingerprinted public shell caching (`/` and `/assets/*`, never `/api/*`), push notifications using `/icon-192.png`, `notificationclick` focusing/navigating existing same-origin authenticated tabs before opening a new window, and tab-scoped sanitized scorecard snapshots in `sessionStorage`. |
| **Express Server** | `backend/server.js`, `backend/app.js`, `backend/production.js` | Single-port HTTP + WebSocket server, CSP & security headers, trusted-proxy handling (`TRUST_PROXY_HOPS`), `/api/health` liveness, cached `/api/ready` DB readiness probe. |
| **Authentication** | `backend/auth.js` | Email normalization, bcrypt cost-12 password hashing, HS256 JWTs (`1h`), PostgreSQL-backed revocable `AuthSession` checks on every protected HTTP/WS request, `FAN`/`ADMIN` role separation. |
| **Cricket Scoring** | `backend/cricket.js`, `backend/match-setup.js`, `backend/scoring.js`, `backend/score-routes.js`, `backend/match-reports.js` | Versioned setup revisions, Serializable transaction scoring with optimistic locking (`409` conflict), T10/T20/ODI/Test rules, free hits, run-out crossing, declarations, follow-on, snapshot `UNDO`, report projections. |
| **Demo & Live Room** | `backend/demo.js`, `backend/room.js`, `backend/quiz.js`, `backend/live.js`, `backend/relay.js`, `backend/alerts.js` | Wall-clock deterministic looping T10 demo, moderated & rate-limited fan chat, live lockable match/over predictions + scoring quiz, ordered `/ws?since=seq` replay before `SUBSCRIBED`, optional Redis fan-out and VAPID wicket push. |
| **Database** | `backend/db.js`, `backend/prisma/schema.prisma`, `backend/prisma/migrations/` | Pooled Neon runtime via `@prisma/adapter-neon`; direct WSS-proxied migrations via `backend/scripts/neon-migrate.js`. |

## 3. Data Model Summary

- **`User` & `AuthSession`:** Identity, `Role` (`FAN` mapped to DB `USER`, `ADMIN`), per-session revocable tokens.
- **`Team`, `Player`, `Match`, `MatchSetup`, `PlayingMember`, `Innings`:** Normalized fixtures, versioned 11-player lineups, toss decisions, and opening batters/bowler.
- **`ScoreEvent`:** Immutable append-only event log per `(matchId, version)` storing action + full state snapshot for deterministic auditability, replay, and `UNDO`.
- **`DemoStream`:** Single persisted demo recording (`startedAt`, `actions`, `advances`) reconstructed deterministically on any server restart.
- **`ChatMessage`:** Match-scoped moderated messages (`VarChar(280)`), indexed by `(matchId, id)` and `(userId, createdAt)` for rolling rate limits.
- **`QuizEntry` & `Prediction`:** Rules quiz answers per `(matchId, userId, round)` and live lockable fan predictions per `(matchId, userId, target)` with server-computed `correct`, `points`, and `settledAt`.

## 4. AI/ML Pipeline & Fault Isolation

- **Zero-dependency core:** All commentary emphasis (`backend/language.js`), chat moderation (`backend/language.js`), question intent classification (`frontend/src/questionModel.js`), and highlight ranking/statistics (`frontend/src/matchInsights.js`) run deterministically in-process without external APIs.
- **Scoring & report independence:** `POST /api/matches/:id/score` commits `ScoreEvent` rows without calling AI commentary, and `room.sharedReport(matchId)` deduplicates concurrent report builds. Report generation catches commentary errors and falls back to `describe()`, while `demo.js` builds commentary lazily on report/ball reads.
- **Optional Gemini fallback (`backend/gemini.js` & `frontend/src/MatchAssistant.jsx`):** `MatchAssistant` runs `insights.explain()` locally first and only forwards `unclassified` queries to `POST /api/matches/:id/ask`. On the backend, `resolveWithFallback()` uses `GEMINI_API_KEY` when configured (`3.5s` timeout), passes compact non-sensitive scorecard JSON, and returns structured `{ answer, status, source }` states (`matched`, `gemini`, `gemini_unavailable`, `unsupported`) so the UI never fabricates statistics or masks unavailable AI keys.

## 5. Security Boundaries

- Secrets (`DATABASE_URL`, `JWT_SECRET`, `VAPID_PRIVATE_KEY`, `GEMINI_API_KEY`, `REDIS_URL`) stay strictly server-side (`backend/.env` is Git-ignored).
- All user inputs are strictly schema-validated (unknown fields rejected, UUIDs validated, React escapes rendered text).
- Production CSP restricts origins (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `connect-src 'self'`).
- Rate limits guard signup/login (`20` / 15 min) and chat (`5` / 10 sec serialized per user in PostgreSQL).
