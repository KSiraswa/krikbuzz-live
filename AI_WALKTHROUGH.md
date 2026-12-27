# Krikbuzz Live — AI Walkthrough & Judge Presentation Guide

This guide provides **three presentation timings** (5 minutes, 10 minutes, and 15–20 minutes), full technical documentation covering architecture, database design, real-time systems, AI algorithms, security, scalability, and limitations, a live demonstration script with exact URLs/buttons/questions, a localhost backup plan, and 34 judge Q&As grounded directly in the verified codebase.

---

## 1. Three Presentation Versions

### Version A — Concise 5-Minute Presentation

> **Target format:** Fast competition pitch + core AI demo (~5:00).

- **0:00–0:45 | Introduction, Problem & Solution:**
  - Introduce **Krikbuzz Live** (`KSiraswa/krikbuzz-live`), a real-time multi-role cricket match centre built for low-latency live scoring, interactive fan engagement, offline scorecard resilience, and grounded cricket Q&A.
  - Problem: Amateur/club matches lack live ball-by-ball updates, fans leave separate apps for chat/predictions, and unconstrained LLM chatbots hallucinate scores or block live scoring writes.
  - Solution: WebSocket (`ws`) delta streaming paired with an **in-process zero-dependency AI layer** (TF-IDF + cosine similarity intent classifier, deterministic scorecard engine, k-NN highlight ranker, template commentary selector, and Multinomial Naive Bayes chat moderator), plus an **optional** server-side Gemini fallback (`POST /api/matches/:id/ask`).
- **0:45–1:45 | System, Database & Real-Time Architecture:**
  - React 19 SPA + PWA (`sw.js`, `sessionStorage` offline recovery) -> Express 5 + `ws` (`backend/production-server.js`) -> Prisma ORM + Neon Serverless PostgreSQL (`neondb`, 7/7 migrations applied).
  - Monotonic `seq` ordering and replay buffer (`room.js` + `/ws?matchId=...&since=...`) keep 50 concurrent WebSocket users synced with `0` missing, duplicate, or out-of-order events (`28–113 ms` local latency).
- **1:45–3:45 | Live Demonstration (Grounded AI & Live Sync):**
  - Open **Ask AI** (`https://krikbuzz-live-production-55d0c841.up.railway.app/matches/demo/insights`): ask `Who scored the most runs?` (shows **Local stats** badge + answer grounded in live innings report) and an unambiguous single-name player query like `How many runs did Ravi make?` vs an absent player (`Sachin`), plus voice mic control and 3 ranked **Innings highlights** (`Maximum (6)`, `Key wicket`, `Boundary (4)`).
  - Open **Overview** (`https://krikbuzz-live-production-55d0c841.up.railway.app/matches/demo/live`): show live ball stream, moderated fan chat (Multinomial NB rejects abuse with `422`), live over/winner predictions (`0–5`, `6–10`, `11+`), and Web Push alerts toggle when configured.
- **3:45–4:30 | AI Pipeline, Security & Failure Isolation:**
  - Scoring commits (`POST /api/matches/:id/score`) never wait on AI. Commentary is template-based (**not** generative LLM prose), and AI errors fall back cleanly to `describe()`.
  - Security: `bcryptjs`, revocable `AuthSession` JWTs, role separation (`FAN` vs `ADMIN`), rate limits, custom security headers in `backend/production.js`, and no PII sent to offline storage or Gemini.
- **4:30–5:00 | Performance, Limitations & Future Scope:**
  - `65/65` automated tests passing (`9/9` frontend, `52/52` backend, `4/4` release), `0` npm audit vulnerabilities, `500/500` local WS deliveries across 50 concurrent clients (`p95 111 ms`).
  - Limitations: single-instance deployment initially (live Redis unverified without managed Redis), optional Gemini key unset locally, template-based commentary, Chromium-dependent Web Speech API.

---

### Version B — Detailed 10-Minute Presentation

> **Target format:** End-to-end engineering + AI showcase (~10:00).

- **0:00–1:15 | Problem Statement & Product Overview:**
  - Show how scoring admins, live fans, and moderators interact in one authenticated app without third-party polling bloat or fabricated AI metrics.
- **1:15–2:45 | Architecture, Tech Stack & Database Design:**
  - Walk through `frontend/` (React 19, Vite, PWA Service Worker) and `backend/` (Express 5, `ws`, Prisma 7 + `@prisma/adapter-neon`, `web-push`, `ioredis` relay interface).
  - Highlight the 13 relational tables in `backend/prisma/schema.prisma`: `User`, `AuthSession`, `Team`, `Player`, `Match`, `MatchSetup`, `PlayingMember`, `Innings`, `ScoreEvent`, `DemoStream`, `ChatMessage`, `QuizEntry`, `Prediction`.
- **2:45–4:15 | Real-Time Streaming, Reconnection Replay & Edge Cases:**
  - Explain monotonic sequence numbers (`seq`), WS replay on reconnect (`SUBSCRIBED-139` catching up missed `ball-137..139` + `ball-140`), demo missed-tick catch-up (`live.js` bounded loop up to 20 balls for wicket alerts), in-flight `room.sharedReport()` deduplication, and `Prediction` atomic `$transaction` settlement (plus `VOID` for uncompleted overs and UNDO accuracy).
- **4:15–6:45 | AI Algorithms Deep Dive:**
  - **Question Understanding (`questionModel.js` + `matchInsights.js`):** Unigram + bigram TF-IDF cosine similarity (`0.24` match threshold, `0.05` ambiguity margin above `0.38`), `matchPlayers()` supporting unambiguous single-name queries, multi-match disambiguation prompts, and absent-player refusal; optional backend Gemini (`POST /api/matches/:id/ask`, `3.5s` timeout, `Local stats` / `Gemini fallback` / `Unsupported question` / `AI service unavailable` badges).
  - **Commentary & Highlights (`language.js`, `matchInsights.js`):** Nearest-example TF-IDF selector picking context-aware commentary templates (**explicitly deterministic/template-based, not free-form LLM text**) + k-NN highlight importance ranker returning up to 3 distinct deliveries per innings.
  - **Chat Moderation (`language.js`):** Multinomial Naive Bayes with Laplace smoothing + blocked-term regexes rejecting abusive chat (`422`) without raw HTML injection.
  - **Voice Input:** Browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`).
- **6:45–8:45 | Live Demo Sequence:**
  - Walk through Admin Manual Scoring + UNDO (`/matches/<fixtureId>/live`), Demo Live Stream + Chat + Predictions + Leaderboard (`/matches/demo/live`), Ask AI + Voice + Highlights (`/matches/demo/insights`), and Offline Scorecard reload recovery.
- **8:45–10:00 | Verification, Security, Scalability & Roadmap:**
  - Share local benchmarks (`65/65` tests, `50` WS users, `500/500` deliveries, `0` errors), honest status on optional integrations (`GEMINI_API_KEY`, Web Push HTTPS delivery, live Redis), and future roadmap.

---

### Version C — Complete 15–20-Minute Technical Walkthrough

> **Target format:** Deep architectural review for technical judges (~15–20 min). Allocate timings flexibly within each block.

#### 1. Project Introduction & Problem Statement (0:00–2:00)
- **Project:** Krikbuzz Live is an interactive cricket scoring, match-intelligence, and fan-engagement web application built around a deterministic scoring ledger and low-latency WebSockets.
- **Problems Solved:**
  1. Traditional club/tournament scoring tools separate scoring entry, commentary, fan rooms, and match analytics.
  2. Naive AI integrations let hallucinating LLMs invent player runs, slow down ball commits, or fail completely when third-party API keys are absent.
  3. Unstable stadium networks drop WebSocket frames or wipe scorecards on reload.

#### 2. Solution & System Architecture (2:00–4:30)
```mermaid
flowchart LR
    U["Browser SPA + PWA<br/>(React 19, Vite, sw.js)"] -->|HTTPS REST / Auth| API["Express 5 API + Static Host<br/>(backend/app.js & production.js)"]
    U <-->|"WSS / WS (?matchId&since)"| WS["WebSocket Hub<br/>(backend/room.js & live.js)"]
    U -->|Client-side local AI & Voice| LOCAL["TF-IDF + Cosine Stats + k-NN<br/>(questionModel.js & matchInsights.js)"]
    LOCAL -->|Unclassified questions -> /ask| GEM["Optional Gemini Fallback<br/>(backend/gemini.js, 3.5s timeout)"]
    API --> PG["Neon Serverless PostgreSQL<br/>(Prisma 7, 7/7 Migrations)"]
    WS --> PG
    WS -.->|"Optional multi-instance pub/sub"| RED["ioredis Relay<br/>(backend/relay.js)"]
    WS -->|Triggered on wicket| PUSH["Web Push Worker<br/>(backend/alerts.js)"]
```
- **Single-process production footprint:** `backend/production-server.js` serves the fingerprinted Vite bundle (`frontend/dist`), REST API (`/api/*`), readiness probe (`/api/ready`), and WebSocket endpoints (`/ws`, `/api/live`) from one Node 24 port (`process.env.PORT`) to keep free-tier deployment simple and eliminate CORS drift.

#### 3. Database Architecture (4:30–6:00)
- **Engine & Driver:** PostgreSQL 16 (hosted on Neon `silent-tree-89738070`, `neondb`; isolated automated tests use in-process PostgreSQL via `@electric-sql/pglite` and `PGLiteSocketServer`).
- **Schema (`backend/prisma/schema.prisma`, 7/7 migrations applied):**
  - Identity & Access: `User` (`FAN`/`ADMIN`), `AuthSession` (server-side session revocation via `jti` + expiry).
  - Cricket Core: `Team`, `Player`, `Match` (`DRAFT`/`READY`/`LIVE`/`BREAK`/`FINISHED`), `MatchSetup`, `PlayingMember`, `Innings`, `ScoreEvent` (immutable/undoable ball-by-ball ledger with extras, dismissals, striker/non-striker/bowler).
  - Real-time Engagement: `DemoStream` (persisted state of the always-live looping T10 demo), `ChatMessage` (moderated messages), `QuizEntry` (trivia scoring), `Prediction` (`MATCH_WINNER` / `WINNER:<cycle>` / `OVER:<innings>:<over>`).

#### 4. Technology Stack (6:00–7:00)
- **Frontend:** React 19, Vite 8, custom CSS design tokens, browser Web Speech API, Service Worker (`frontend/sw.js`), Web Manifest (`manifest.webmanifest`), `sessionStorage` snapshot cache (`offline.js`).
- **Backend:** Node.js 24, Express 5, `ws`, Prisma 7 + `@prisma/adapter-neon`, `bcryptjs`, `jsonwebtoken`, `express-rate-limit`, `validator`, `web-push`, `ioredis` (optional).
- **Quality & Testing:** Node built-in test runner (`node --test`), ESLint, Playwright (`playwright-core` headless Chromium desktop & mobile checks), supplemental Node audit scripts (`dist/audit/*.cjs`).

#### 5. Real-Time Communication & State Consistency (7:00–9:00)
- **WebSocket Protocol (`room.js`, `useMatchFeed.js`):** Every match update emits a JSON frame tagged with a monotonically increasing `seq` integer. Clients track `lastSeq` and reconnect with `?matchId=...&since=<lastSeq>`, receiving missed events (`ball-*`, `SCORE`, `chat`, `leaderboard`) followed by `SUBSCRIBED-<seq>`.
- **Polling Fallback & Recovery:** If WebSockets drop or return transient 5xx, `useMatchFeed.js` falls back cleanly and refreshes leaderboard/team state automatically (`FanDashboard.jsx`, `FanRoom.jsx` clear stale error banners on success).
- **Demo Loop Catch-Up (`live.js`):** `tick()` advances every ~2 seconds (`LOOP_MS`) and loops over missed deliveries (`start..version`, capped at 20 deliveries per tick) so wicket push alerts are not skipped if a timer tick lags.
- **UNDO & Settlement Consistency (`scoring.js`, `quiz.js`):** Soft-undo (`POST /api/matches/:id/undo`) marks the latest ball inactive, invalidates cached room reports, recalculates predictions atomically via `WeakMap`-coalesced `$transaction` updates, and awards `"VOID"` (0 pts) if an innings concludes before a predicted over finishes.

#### 6. AI Algorithms & Failure Isolation (9:00–13:30)
Let's trace all 9 components cleanly for judges:

1. **Multinomial Naive Bayes Chat Moderation (`backend/language.js`):**
   - Trained in-memory on labeled constructive cricket fan messages (`ok`) vs abusive/harassing utterances (`block`).
   - Uses unigram counts with add-1 Laplace smoothing (`P(token | class) = (count + 1) / (total + V)`) plus explicit blocked-term regex patterns. Rejects harmful posts with `422` before database persistence; chat output is rendered as plain React text (0 raw HTML injection).
2. **TF-IDF + Cosine Similarity Question Classifier (`frontend/src/questionModel.js`):**
   - Extracts normalized unigrams and bigrams with cricket-domain stopword filtering and safe synonym folding (`batters -> batter`, `bowlers -> bowler`, `concede -> conceded`).
   - Computes sublinear TF (`1 + log(tf)`) × smooth IDF (`log((1 + N) / (1 + df)) + 1`), L2-normalizes each vector, and scores cosine similarity against labeled topic examples (`summary`, `top_scorer`, `best_bowler`, `last_wicket`, `biggest_over`, `extras`, `boundaries`, `run_rate`, `chase`, `partnership`, `recent`, `result`).
   - Strict gating: rejects queries below `0.24` similarity or when a competing intent sits within `0.05` above `0.38`.
3. **Deterministic Statistical Grounding & Player Resolution (`frontend/src/matchInsights.js`):**
   - Matched intents route to pure functions operating over the authenticated match report (never guessed numbers).
   - `matchPlayers()` detects full names, unambiguous single-token first-name or surname matches inside explicit player slots (`How many runs did Ravi make?`), prompts for disambiguation if multiple playing-XI players share that token, and declines absent players (`How many sixes did Sachin hit?` -> `No matching player in these teams...`) without falling back to team totals.
4. **Nearest-Neighbour Template Commentary (`backend/language.js`):**
   - A small TF-IDF nearest-example classifier selects an emphasis descriptor (`wicket`, `six`, `four`, `wide`, `noBall`, `overEnd`, `calm`, `rotate`, `boundary`, `milestone`, `strike`), and deterministic templates format **only** recorded striker, bowler, run, wicket, and over values.
   - **Transparency:** This produces crisp, low-latency, domain-accurate ball commentary — it is **template-based AI commentary**, not generative LLM output.
5. **k-NN Highlight Ranking (`frontend/src/matchInsights.js`):**
   - Scores every recorded delivery via weighted feature/cosine relevance (wickets, boundaries/maximums, milestones, over impact), selects up to 3 **distinct** deliveries per innings sorted chronologically, and attaches grounded badges (`Key wicket`, `Maximum (6)`, `Boundary (4)`, `Turning point`).
6. **Optional Gemini Integration (`backend/gemini.js` & `frontend/src/MatchAssistant.jsx`):**
   - `MatchAssistant.jsx` evaluates `insights.explain()` locally first (`Local stats` badge).
   - Only when `local.kind === 'unclassified'` does the frontend call `POST /api/matches/:id/ask`.
   - Server-side `resolveWithFallback()` runs the shared classifier first, and if still unclassified and `GEMINI_API_KEY` is present, sends compact non-PII scorecard summary JSON to `gemini-2.5-flash` with an `AbortSignal.timeout(3500)` (`3.5s`).
   - The UI distinguishes valid grounded answers (`Local stats`, `Gemini fallback`, `Grounded answer`), out-of-scope questions (`Unsupported question`), and missing/unreachable external keys (`AI service unavailable`).
7. **Voice Transcription (`frontend/src/MatchAssistant.jsx`):**
   - Uses browser Web Speech (`SpeechRecognition` / `webkitSpeechRecognition`) with visible disclosure (`Your browser may send speech to its recognition service.`), submitting spoken transcripts through the exact same grounded pipeline.
8. **AI Failure Isolation:**
   - Ball commits never call Gemini or await commentary failure; report routes wrap commentary generation in `try/catch` falling back to `describe()` (`LOCAL=0` test verified continuous `200` responses even when commentary throws in a disposable process); `room.sharedReport()` deduplicates concurrent report builds.

#### 7. Live Demonstration, Security, Performance & Wrap-up (13:30–20:00)
- Run the exact sequence in **Section 2** below.
- Review **Security** (JWT `AuthSession` revocation, RBAC, `express-rate-limit`, `TRUST_PROXY_HOPS`, custom headers in `backend/production.js`), **Scalability** (single instance now, optional `ioredis` relay prepared), **Performance** (`65/65` tests, `50` WS users / `500/500` events / `0` lost / `113 ms` max local latency), **Limitations**, and **Future Scope** (Sections 3–4).

---

## 2. Live Demonstration Sequence (Exact URLs, Clicks & Questions)

Replace `<BASE_URL>` with the live public URL **`https://krikbuzz-live-production-55d0c841.up.railway.app`** (or `http://127.0.0.1:4000` for localhost backup).

1. **Match Centre & Authentication:**
   - Visit `<BASE_URL>/` -> click **Log in** (`/login`) and sign in as Admin (or Fan). Verify **Connected** pill and **Match centre** (`/`) showing the looping **Kochi Waves vs Jaipur Suns** T10 demo (and any seeded fixture if authorized in DB).
2. **Admin Live Scoring & UNDO (Admin account):**
   - Navigate to `<BASE_URL>/matches/<fixtureId>/live` -> In **Record delivery**, click `4`, `6`, `1`, then click **Undo last action** to verify atomic rollback and leaderboard consistency -> Switch to **Scorecard** (`<BASE_URL>/matches/<fixtureId>/scorecard`) to confirm stats recalculate.
3. **Fan Room, Predictions, Chat Moderation & Leaderboard (Fan account):**
   - Navigate to `<BASE_URL>/matches/demo/live`.
   - Under **Live fan predictions**, pick `Kochi Waves` (Match winner in Innings 1) and an available over bracket (`0–5`, `6–10`, or `11+` runs) for the upcoming over; wait ~15s across over completion to show live automatic settlement.
   - Under **Fan chat**, submit `"What a great start!"` (`201` accepted), then submit `"You are an idiot"` -> UI shows rejection notice (`422` Multinomial NB + rule block).
   - Under **Scoring quiz**, select an option and observe **Match leaderboard** updating cleanly.
   - Click **Get wicket alerts** (when VAPID keys are configured on host & browser permission is granted) to test Web Push registration (`GET`/`POST /api/matches/demo/alerts`).
4. **Ask AI, Player Queries, Optional Gemini & Voice Controls:**
   - Click the **Ask AI** tab (`<BASE_URL>/matches/demo/insights`).
   - Click suggestion chips or enter:
     1. `"Who scored the most runs?"` -> returns `Local stats` badge + recorded top scorer (e.g., `Liam Roy led the scoring with 34.`).
     2. `"How many runs did Ravi make?"` -> resolves unambiguous first name `"Ravi Dev"` (e.g., `Ravi Dev scored 33 runs from 17 balls...`, or states no figures if he has not batted/bowled yet in Innings 2).
     3. `"How many sixes did Sachin hit?"` -> returns `Unsupported question` badge + `No matching player in these teams. Try a suggestion or enter a player’s full name.` without inventing stats.
     4. `"Match summary"` -> returns `Local stats` badge + both innings totals, run rate, chase target, and leaders.
     5. `"Weather in Spain?"` -> calls `POST /api/matches/demo/ask`; on the current Railway instance where optional `GEMINI_API_KEY` is unset, shows `Unsupported question` cleanly rather than fabricating; when `GEMINI_API_KEY` is configured, Gemini handles open cricket questions grounded in the scorecard JSON or returns `UNSUPPORTED`.
   - Click the **Microphone** icon (`Ask by voice`) next to the submit button (Chromium browser with mic permission) and ask `"What is the run rate?"`.
   - Review **Innings highlights** (up to 3 distinct key deliveries with grounded badges such as `Boundary (4)`, `Maximum (6)`, `Key wicket`) and click any bar in **Runs by over** to inspect that over's ball-by-ball log.
5. **Offline Scorecard Check, Match History & Mobile View:**
   - Open **Scorecard** (`<BASE_URL>/matches/demo/scorecard`), simulate offline in DevTools -> reload page -> **Offline scorecard** snapshot loads from `sessionStorage` cleanly -> restore network and click **Retry connection** -> recovers **Connected**.
   - Visit `<BASE_URL>/history` to inspect Match history, and resize viewport to `390×844` -> verify zero horizontal overflow across all tabs.

---

## 3. Localhost Backup Demonstration Plan

If public hosting or internet connectivity fails during judging:

1. From `c:\Users\91842\Documents\krikbuzz-live`, confirm `backend/.env` points to a reachable PostgreSQL instance (or local PostgreSQL / Neon) and the frontend bundle is built:
   ```powershell
   npm run build
   node backend/production-server.js
   ```
2. Wait for `http://127.0.0.1:4000/api/ready` (or configured `PORT`) to return `200 {"status":"ready"}`.
3. Open `http://127.0.0.1:4000/` in Chromium for the exact same SPA, WebSocket feed, demo T10 match, Admin scoring, Ask AI, and offline scorecard demo. (If needed completely offline without Neon internet, point `DATABASE_URL` to a local PostgreSQL instance and run `npm run db:deploy --prefix backend` + `npm run seed:demo --prefix backend`.)

---

## 4. Verified Performance, Limitations & Future Scope

### Verified Local Performance Results
- **Public Application URL:** `https://krikbuzz-live-production-55d0c841.up.railway.app`
- **Automated Local Suite (`npm test`):** **65/65 passed** (`9/9` frontend unit, `52/52` backend integration/unit against `@electric-sql/pglite`, `4/4` production release tests) + **ESLint 0 errors**.
- **Production Browser Verification (`npm run test:browser`):** Passed at desktop (`1280×900`) and mobile (`390×844`) widths; zero uncaught errors.
- **Dependency Security (`npm audit`):** `0` vulnerabilities across root, `backend/`, and `frontend/`.
- **Local Supplemental Audit Probes (`dist/audit/*.cjs`):** All 5 probes exited `0`:
  - `load.cjs`: **50** concurrent authenticated users, **500/500** WebSocket deliveries (`0` missing, `0` duplicates, `0` out-of-order), min **28 ms**, median **70 ms**, P95 **111 ms**, max **113 ms**; reconnect replay verified (`["ball-137","ball-138","ball-139","SUBSCRIBED-139","ball-140"]`, `equal: true`, `scoreAgrees: true`).
  - `extra.cjs`, `localmodel.cjs`, `ui.cjs`, `restart.cjs`: all passed (`0` horizontal overflow, offline reload `true`, restart persistence identical, multi-process DB replay verified).
- **Live Hosted Verification (`https://krikbuzz-live-production-55d0c841.up.railway.app`):**
  - HTTPS endpoints `/`, `/api/health`, `/api/ready`, `/manifest.webmanifest`, and `/sw.js` all returned `200 OK` (`server: railway-hikari`, matching deployed Vite bundle `index-2cozo9Ji.js`, custom security headers verified).
  - Fan auth/RBAC (`signup` `201`, `login` `200`, `logout` `204` -> `401`, `/api/auth/admin` & `POST /api/teams` Fan blocked `403`), live WSS (`/ws?matchId=demo` -> `SUBSCRIBED:6090` -> `ball:6091..6092`) + reconnect replay (`?since=6090` -> `ball:6091..6095` + `SUBSCRIBED:6095`), Chromium WSS (`Connected`, `wsErrors: []`, live score progression), live quiz (`201`) + over prediction (`OVER:47:2:7` settled automatically) + leaderboard update, moderated Fan chat (`422` block / `201` allow), Ask AI (`Local stats`, single-token player `Ravi`, absent player `Sachin` -> `Unsupported question`), 3 highlights, Voice control presence, SW + Offline scorecard recovery, and mobile (`390×844`) `0` horizontal overflow all verified live.
  - Admin manual scoring live on Railway awaits `npm run admin:first --prefix backend`; optional `GEMINI_API_KEY` & `VAPID_*` keys are unset on Railway; hosted 50-client load script (`scripts/hosted-load-check.js`) is ready and awaiting operator approval.

### Honest Limitations & Future Scope
- **Commentary generation:** Uses nearest-example TF-IDF classification + deterministic context templates (reliable, zero hallucinations, bounded stylistic variety compared to an LLM).
- **Gemini live API:** Integration + timeout + UI badges are tested via mocks; live remote provider inference requires setting `GEMINI_API_KEY` on the server.
- **Web Push & Voice:** Local VAPID keys are generated into ignored `backend/.env` and tested in automated mock suites; live browser push delivery requires HTTPS hosting and explicit user notification permission. Voice recognition depends on browser Web Speech API support.
- **Scaling:** Deployed initially on a single backend instance (`REDIS_URL` optional); `ioredis` pub/sub relay is verified via unit/mock tests, while real multi-instance Redis load testing awaits a managed Redis service.
- **Future Scope:** Multi-language commentary templates, wagon-wheel shot coordinates, tournament points tables, Redis-backed multi-node WebSocket fan-out, and expanded Gemini tool-grounded player comparisons when funded.

---

## 5. Judge Questions & Answers (34 Q&As)

1. **Q: Why use TF-IDF and cosine similarity instead of calling an LLM on every Ask AI question?**
   A: Local TF-IDF + cosine similarity runs in sub-millisecond time in the browser with zero API cost, zero network latency, works offline from the loaded report, and guarantees zero numeric hallucinations by mapping intents to deterministic scorecard calculations.
2. **Q: Isn't your AI commentary just static strings or an LLM?**
   A: Neither pure static prose nor an LLM: `backend/language.js` uses a nearest-example TF-IDF text classifier to pick the match situation's commentary emphasis (e.g., `boundary`, `wicket`, `milestone`, `rotate`), then fills a context-aware template strictly with recorded match entities and numbers.
3. **Q: How does Ask AI prevent hallucinating scores for players not in the match?**
   A: `matchPlayers()` scans only the recorded batting, bowling, and playing-XI lists for the selected match. Absent names (like `"Sachin"` in the demo) trigger an explicit `absent_player` response (`No matching player in these teams...`) and never fall back to team totals or external cricket knowledge.
4. **Q: What happens when a user enters only a first name like `"Ravi"`?**
   A: If `"Ravi"` uniquely matches one player in the match (`"Ravi Dev"`), `matchInsights.js` answers with his stats. If two players share that token, it returns an `ambiguous_player` prompt listing both full names and asks the user to clarify.
5. **Q: Why did you connect `MatchAssistant.jsx` to `/api/matches/:id/ask` if local AI handles common questions?**
   A: So users have one seamless box: supported questions resolve instantaneously offline/locally (`Local stats` badge), while `unclassified` open questions escalate to `POST /api/matches/:id/ask` where an optional server-side `GEMINI_API_KEY` can answer concisely from grounded scorecard JSON—or clearly show `Unsupported question` / `AI service unavailable`.
6. **Q: How do you guarantee Gemini cannot leak private user data or stall the server?**
   A: `backend/gemini.js` strips all emails, tokens, and chat messages, passing only compact team/batsman/bowler/over JSON, and enforces an `AbortSignal.timeout(3500)` timeout. Any error or missing key degrades cleanly without blocking scoring or reports.
7. **Q: How do you moderate fan chat without blocking benign enthusiasm like `"You are amazing!"`?**
   A: `backend/language.js` combines a Multinomial Naive Bayes classifier (trained on cricket fan praise vs harassment/insults with Laplace smoothing) with targeted blocked-term patterns, plus per-account rate limiting (`>5` posts in 10s -> `429`).
8. **Q: Could someone inject `<script>` tags into Fan Chat?**
   A: No. `ChatMessage` strings are validated, stripped/checked, stored as plain text, and rendered solely through React's auto-escaped DOM text nodes (`Chat raw elements 0` verified in `dist/audit/ui.cjs`).
9. **Q: How are k-NN Innings Highlights selected so three sixes by the same ball event don't duplicate?**
   A: `selectHighlights()` scores each delivery using cosine similarity over engineered cricket importance features, sorts candidates by score, and de-duplicates by ball key before re-sorting chronologically and emitting up to 3 items with reason badges.
10. **Q: What stops an Admin or remote AI failure from breaking live ball scoring?**
    A: `POST /api/matches/:id/score` commits the `ScoreEvent` transaction to PostgreSQL first without calling external AI. Report builders catch commentary exceptions and degrade to plain `describe()`, as proven by `dist/audit/localmodel.cjs`.
11. **Q: How do you guarantee WebSocket clients don't miss or reorder balls during brief Wi-Fi drops?**
    A: Each broadcast envelope carries a sequential `seq` counter backed by a per-match replay queue (`room.js`). Reconnecting clients send `&since=<lastSeq>`, receive missed balls in order, get `SUBSCRIBED-<seq>`, and resume live streaming.
12. **Q: What happens when 50 authenticated users connect to a live match simultaneously?**
    A: In `dist/audit/load.cjs`, 50 concurrent WebSocket users over 10 consecutive ticks received `500/500` events with `0` missing, `0` duplicates, `0` out-of-order frames, median `70 ms` latency, and max `113 ms`.
13. **Q: Why use PostgreSQL (Neon) and PGlite instead of SQLite in tests?**
    A: Production uses PostgreSQL (`backend/prisma/schema.prisma` with Prisma enums, partial/composite indexes, and migrations). Automated tests run `@electric-sql/pglite` (`PGLiteSocketServer`) so tests validate real PostgreSQL SQL semantics in complete isolation from Neon production data.
14. **Q: How do you settle Live Predictions when an Admin uses UNDO or an innings finishes mid-over?**
    A: `quiz.settlePredictions()` runs inside a Prisma `$transaction` using a `WeakMap` per-match lock to avoid redundant concurrent writes. On UNDO, affected predictions reopen or recompute cleanly; if an innings ends before a predicted over finishes (`inn.balls < overNum * 6`), `overBracket()` marks it `"VOID"` (0 points).
15. **Q: Could an Admin vote in Fan Predictions or a Fan alter scores?**
    A: No. Role-based middleware (`requireRole('ADMIN')` vs `'FAN'`) returns `403` if a Fan attempts team/player/match/scoring writes or if an Admin tries to submit quiz/prediction entries. Admins can still inspect the leaderboard.
16. **Q: How can a malicious user manipulate quiz or prediction points via crafted payloads?**
    A: They cannot: `quiz.js` rejects unexpected payload fields (`400`, e.g., sending `"points"`), locks predictions strictly before the target over or chase starts (`409`), enforces one entry per user per target, and computes points server-side only.
17. **Q: What are those custom security headers if `helmet` isn't installed?**
    A: `backend/production.js` attaches middleware setting `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(self), geolocation=()`, and a tight `Content-Security-Policy` allowing only self-origin assets and same-origin `ws:`/`wss:` connects (keeping `microphone=(self)` so Voice Ask AI continues working).
18. **Q: How do you prevent rate-limit spoofing behind Railway or Render reverse proxies?**
    A: Express `trust proxy` is explicitly configured via `TRUST_PROXY_HOPS` (`1` in `render.yaml`) rather than blindly trusting arbitrary `X-Forwarded-For` chains, protecting `express-rate-limit` per-client IP throttling.
19. **Q: Why does offline mode use `sessionStorage` instead of `localStorage` or IndexedDB?**
    A: `frontend/src/offline.js` stores sanitized, non-PII scorecard snapshots scoped to the active browser tab in `sessionStorage`, ensuring snapshots do not linger across shared devices after the tab closes while letting fans reload scorecards offline.
20. **Q: Could `sw.js` accidentally cache private authenticated API JSON?**
    A: No. `frontend/sw.js` explicitly checks `url.pathname.startsWith('/api/')` and only applies cache/shell logic to navigation (`/`), `/manifest.webmanifest`, `/icon-*.png`, and Vite fingerprinted `/assets/*`.
21. **Q: How does notification clicking work for Web Push wicket alerts?**
    A: When a user clicks a push notification (`frontend/sw.js` `notificationclick`), the Service Worker looks for an open same-origin window client, calls `.navigate(url)` and `.focus()`, and only falls back to `clients.openWindow(url)` if no existing tab is open.
22. **Q: Why didn't the Always-Live Demo trigger wicket alerts if two balls happened during a tick jump?**
    A: We fixed `backend/live.js` `tick()` to iterate over missed demo deliveries between the previous version and current version (bounded at 20 deliveries per tick) and forward every wicket delivery cleanly to `alerts.notify()`.
23. **Q: How did you prevent thundering-herd DB queries when 50 fans open Ask AI / Report at once?**
    A: `room.sharedReport(matchId)` in `backend/room.js` caches the built report for the current score version and coalesces concurrent in-flight build promises for the same `matchId`, invalidated automatically on score commits and UNDOs.
24. **Q: How are Admin accounts created safely without hardcoding default passwords in Git?**
    A: Public `/api/auth/signup` only ever creates `FAN` accounts. When zero Admins exist in the database, a trusted operator runs interactive CLI `npm run admin:first --prefix backend` with direct `DATABASE_URL` access to promote an existing registered account.
25. **Q: Why didn't you deploy with multi-instance Redis right away?**
    A: The user directive prioritizes free-tier single-instance hosting first without provisioning paid services. `backend/relay.js` already implements the `ioredis` pub/sub interface and passes unit/mock tests, while real multi-instance deployment awaits provisioning a live Redis instance.
26. **Q: What happens if `DATABASE_URL` is misconfigured or Neon wakes up cold?**
    A: `/api/health` confirms process liveness while `/api/ready` executes `SELECT 1` against PostgreSQL before platform routers send traffic. `railway.json` sets `healthcheckTimeout: 120` to tolerate cold-start Neon wakeups cleanly.
27. **Q: How did you ensure the demo match seed script won't corrupt production fixtures?**
    A: `backend/scripts/seed-demo.js` (`seedDemoFixture(prisma)`) is idempotent: it reuses existing `"Emerald Strikers"` (`EMR`) and `"Crimson Royals"` (`CRM`) teams, checks player names before creating, skips creating duplicate `READY` fixtures, and only runs when explicitly invoked by the operator.
28. **Q: Why does voice search show a browser warning underneath the input box?**
    A: Chrome's `webkitSpeechRecognition` streams microphone audio to browser vendor speech recognition servers rather than processing strictly on-device, so `MatchAssistant.jsx` displays `"Your browser may send speech to its recognition service."` for informed user consent.
29. **Q: How do you handle ties in Top Scorer, Best Bowler, or Biggest Over?**
    A: Top Scorer and Best Bowler (`wickets`, excluding run outs, tie-broken cleanly / listed jointly when tied) explicitly show tied leaders; Biggest Over includes extras and picks the earliest tied over deterministically.
30. **Q: Can multiple logged-in sessions from one user be invalidated cleanly?**
    A: Yes. Every login creates an `AuthSession` row referenced by the JWT's `jti`; signing out or revoking sessions immediately rejects subsequent HTTP and WebSocket connections without waiting for token expiry.
31. **Q: How do you test UI responsiveness and keyboard accessibility automatically?**
    A: `scripts/browser-check.js` and `dist/audit/ui.cjs` drive real headless Chromium (`playwright-core`) against the compiled production server at desktop and `390×844` mobile viewports, verifying tab-focus order, zero `horizontal` overflow across all tabs, ARIA live regions, voice controls, highlight parity, and offline scorecard reload.
32. **Q: How do you verify schema safety before production deployment?**
    A: Every change goes into additive Prisma migrations (`7/7` applied on Neon `silent-tree-89738070`), validated on PGlite in CI tests and verified via `npm run db:status --prefix backend` and `npm run db:check --prefix backend` against Neon without resetting tables.
33. **Q: Why does the demo T10 fixture regenerate lazily rather than writing 131 rows to Neon every 4 minutes?**
    A: `demo.js` deterministic PRNG computes the 131-ball match script in memory from `DemoStream` (`loopStart`, pause state, cycle counter), so Neon only updates small cursor/chat/prediction rows while all connected clients see identical ball-by-ball progression across server restarts (`RESTART=0`).
34. **Q: What would you improve next with more time or budget?**
    A: Provision managed Redis + horizontal WebSocket sticky/pub-sub scaling, configure live `GEMINI_API_KEY` + end-to-end mobile push alert testing after HTTPS deploy, expand tournament brackets/wagon-wheels, and fine-tune domain cricket NLU benchmarks.
