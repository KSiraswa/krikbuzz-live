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
  WS --> Auth
  WS --> Room
  Browser --> Insights["Local player lookup, intent and highlight ranking"]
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

- **`User` & `AuthSession`:** Identity, `Role` (`FAN` mapped to DB `USER`, `ADMIN`), per-session revocable tokens. The first Admin requires an interactive terminal and exact GRANT confirmation. A serializable read and update checks for an existing Admin and a registered address. Prisma allows 15 seconds to acquire a pooled transaction.
- **`Team`, `Player`, `Match`, `MatchSetup`, `PlayingMember`, `Innings`:** Normalized fixtures, versioned 11-player lineups, toss decisions, and opening batters/bowler.
- **`ScoreEvent`:** Immutable append-only event log per `(matchId, version)` storing action + full state snapshot for deterministic auditability, replay, and `UNDO`.
- **`DemoStream`:** Single persisted demo recording (`startedAt`, `actions`, `advances`) reconstructed deterministically on any server restart.
- **`ChatMessage`:** Match-scoped moderated messages (`VarChar(280)`), indexed by `(matchId, id)` and `(userId, createdAt)` for rolling rate limits.
- **`QuizEntry` & `Prediction`:** Rules quiz answers per `(matchId, userId, round)` and live lockable fan predictions per `(matchId, userId, target)` with server-computed `correct`, `points`, and `settledAt`.

## 4. AI/ML Pipeline & Fault Isolation

- **Zero-dependency core:** All commentary emphasis (`backend/language.js`), chat moderation (`backend/language.js`), question intent classification (`frontend/src/questionModel.js`), and highlight ranking/statistics (`frontend/src/matchInsights.js`) run deterministically in-process without external APIs.
- **Scoring & report independence:** `POST /api/matches/:id/score` commits `ScoreEvent` rows without calling AI commentary, and `room.sharedReport(matchId)` deduplicates concurrent report builds. Report generation catches commentary errors and falls back to `describe()`, while `demo.js` builds commentary lazily on report/ball reads.
- **Question routing** starts with roster and player patterns. TF-IDF vectors of words and word pairs use cosine similarity to select a topic at 0.45 or higher with a margin of at least 0.05. Report calculations supply the answer. Only unclassified questions go to `/ask`, which repeats the check on the server.
- **Optional Gemini** receives the question and a compact innings report including player names, with a 3.5 second timeout. The prompt asks for grounded answers but generated claims are not independently validated. See [API states](API_DOCUMENTATION.md).
- **Commentary** uses one nearest numeric example to choose a template family. **Highlights** use the three nearest labelled examples by weighted squared distance for each ball, then return the three highest scoring balls in time order. **Moderation** combines pattern rules with a smoothed multinomial Naive Bayes score.
- **Revisions and reconnects** follow [the WebSocket protocol](API_DOCUMENTATION.md). One in-flight promise per manual match shares report work. The server discards it on completion or invalidation. Manual corrections append a new state at the next version. Prediction settlement runs after the score transaction and can retry on leaderboard reads.

## 5. Security Boundaries

- Secrets (`DATABASE_URL`, `JWT_SECRET`, `VAPID_PRIVATE_KEY`, `GEMINI_API_KEY`, `REDIS_URL`) stay strictly server-side (`backend/.env` is Git-ignored).
- Routes validate fields and identifiers. Scoring rejects unexpected action fields. React renders chat as text.
- Production CSP restricts origins (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `connect-src 'self'`).
- Rate limits guard signup and failed logins (`20` / 15 min) and chat (`5` / 10 sec serialized per user in PostgreSQL).

## 6. Technical trade-offs

| Decision | Benefit | Cost or failure mode |
| --- | --- | --- |
| Store an action and full state at each score revision | Current score reads and undo can use a specific snapshot. Version checks reject stale writes. | State is repeated across revisions. Reconstructing detailed reports requires a history query. |
| Send revision notifications and support ordered delivery replay | Clients can recover missed balls and refresh corrected scores after disconnects. | Reconnects require a cursor and extra reads. An undo can supersede deliveries, so a client must refresh its report. |
| Re-read the session and role from PostgreSQL | Revocation and role changes take effect on subsequent protected requests. | Database availability and connection startup affect login and protected reads. Readiness checks cover core tables. |
| Use local question matching with deterministic score calculations | Common questions require no provider account. Answers can be compared with the scorecard. | Unfamiliar wording can be declined or classified incorrectly. Optional external fallback introduces network latency and sends the question and player names to a provider. |
| Serve the SPA, HTTP API and sockets from one Node service | One origin simplifies deployment and browser access. | A restart disconnects viewers. Multiple replicas require relay testing and attention to process-local state such as push subscriptions. |
| Cache the public shell and store scorecards in the current tab | A recent scorecard remains readable during an interruption without caching authenticated API responses in the service worker. | A saved view can be stale. Login expiry or clearing the tab removes offline access. |
