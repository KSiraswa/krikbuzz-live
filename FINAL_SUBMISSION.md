# Krikbuzz Live — Competition Submission Package

**Event:** India AI Open Round 2
**GitHub Repository:** `https://github.com/KSiraswa/krikbuzz-live` (`main`)
**Public Application URL:** *PENDING — awaiting Railway / Render deployment confirmation*
**Base Verified Commit:** `ba0290c` *(updated in the final release commit `"Finalize AI integration, deployment readiness and competition walkthrough"` on `main`)*

---

## 1. Project Description

**Krikbuzz Live** is a real-time multi-role cricket scoring platform, fan engagement room, and grounded cricket intelligence assistant. Scorers log deliveries or trigger UNDO atomically while fans follow ball-by-ball WebSocket updates, inspect interactive scorecards, vote in over/winner live predictions and rules quizzes, discuss matches under AI moderation, receive offline scorecard fallbacks (`sessionStorage`), receive optional Web Push wicket notifications, and query an interactive **Ask AI** assistant grounded strictly in real match events.

---

## 2. Technology Stack

- **Frontend:** React 19, Vite 8, Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), Service Worker PWA (`frontend/sw.js`), `sessionStorage` offline cache (`frontend/src/offline.js`).
- **Backend:** Node.js 24, Express 5, `ws` WebSocket server, `bcryptjs`, `jsonwebtoken`, `express-rate-limit`, `validator`, `web-push`, custom security-header middleware (`backend/production.js`), optional `ioredis` relay (`backend/relay.js`), optional `@google/genai`/REST client via `backend/gemini.js`.
- **Database:** Prisma 7 ORM (`@prisma/adapter-neon`) + Neon Serverless PostgreSQL (`neondb`, project `silent-tree-89738070`, **7/7 migrations applied**); isolated test verification uses `@electric-sql/pglite` (`PGLiteSocketServer`).
- **In-Process AI / ML Models:** Multinomial Naive Bayes + regex moderation (`backend/language.js`), TF-IDF + cosine similarity question classifier (`frontend/src/questionModel.js`), deterministic statistics + player entity resolver (`frontend/src/matchInsights.js`), nearest-example TF-IDF commentary selector (`backend/language.js`), k-NN ball highlight ranker (`frontend/src/matchInsights.js`).

---

## 3. Architecture Overview

```mermaid
flowchart TB
    Client["React 19 SPA + Service Worker PWA<br/>(Local TF-IDF AI, Voice Input, sessionStorage Cache)"]
    Server["Single-Port Node 24 Server<br/>(backend/production-server.js: Static SPA + Express 5 + ws)"]
    DB["Neon Serverless PostgreSQL<br/>(7/7 Migrations Applied)"]
    Gem["Optional Gemini 2.5 Flash<br/>(backend/gemini.js -> 3.5s Timeout)"]
    Relay["Optional Redis Relay<br/>(ioredis, Multi-Instance Future)"]

    Client <-->|"HTTPS + WSS (?matchId&since)"| Server
    Server <--> DB
    Server -.->|"Only unclassified /ask + key set"| Gem
    Server -.->|"Unset in single-instance deploy"| Relay
```

Detailed diagrams and component responsibilities are documented in [`ARCHITECTURE.md`](ARCHITECTURE.md).

---

## 4. Core Submission Documentation Index

| Document | Purpose |
| --- | --- |
| [`README.md`](README.md) | Project overview, setup, development commands, and Ask Krikbuzz user guide |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | System layers, WebSocket sequence protocol, AI fault isolation, and security boundaries |
| [`API_DOCUMENTATION.md`](API_DOCUMENTATION.md) | Complete REST API + `/ws` and `/api/live` WebSocket protocol reference |
| [`DEPLOYMENT.md`](DEPLOYMENT.md) | Railway / Render configuration, env variables, Neon migration status, and post-deploy setup |
| [`AUDIT_REPORT.md`](AUDIT_REPORT.md) | Technical verification results, fixed issues, database truth table, and open manual gates |
| [`AI_WALKTHROUGH.md`](AI_WALKTHROUGH.md) | 5-min, 10-min, and 15–20-min scripts, live demo guide, localhost backup, and 34 Judge Q&As |
| [`backend/README.md`](backend/README.md) | Backend engineering docs, data model details, prediction rules, and CLI tools |

---

## 5. Verified Local Test & Performance Evidence

All local suites and load probes ran against the final application code on isolated `@electric-sql/pglite` databases and compiled production bundles:

| Suite / Probe | Scope & Result |
| --- | --- |
| **Build (`npm run build`)** | Exit `0` — Prisma Client generated + Vite production bundle + `sw.js` |
| **Unit & Integration (`npm test`)** | **65/65 passed** (`ESLint 0 errors`, `9/9` frontend, `52/52` backend on PGlite, `4/4` production release tests) |
| **Browser Verification (`npm run test:browser`)** | Passed desktop (`1280×900`) and mobile (`390×844`) responsive checks against production server |
| **Security Vulnerability Audit (`npm audit`)** | `0` vulnerabilities across root, `backend/`, and `frontend/` |
| **Supplemental Audit (`extra`, `localmodel`, `ui`, `restart`)** | All exited `0` (`AI isolation verified`, `0` mobile/desktop horizontal overflow, `offline reload true`, restart DB parity) |
| **Local 50-Client Load Test (`load.cjs`)** | **50** concurrent authenticated users, **500/500** WebSocket deliveries, **0** missing / **0** duplicate / **0** out-of-order, min **28 ms**, median **70 ms**, P95 **111 ms**, max **113 ms**, reconnect replay verified |
| **Hosted Performance Test** | *PENDING — awaiting public Railway/Render URL and operator approval for controlled hosted load testing* |

---

## 6. Competition Screenshots (`screenshots/`)

Fresh screenshots captured from the compiled application with fictional test data (zero private credentials or user PII):

| File | Coverage |
| --- | --- |
| [`01-match-centre-desktop.png`](screenshots/01-match-centre-desktop.png) | Match centre, live fixture card, looping T10 demo link, My teams, Connected badge |
| [`02-live-scoring-admin-desktop.png`](screenshots/02-live-scoring-admin-desktop.png) | Admin manual scoring controls, UNDO action, live fan predictions, scoring quiz & leaderboard slot |
| [`03-demo-live-predictions-chat-desktop.png`](screenshots/03-demo-live-predictions-chat-desktop.png) | Demo T10 overview, active fan predictions, moderated chat, scoring quiz, leaderboard |
| [`04-scorecard-desktop.png`](screenshots/04-scorecard-desktop.png) | Live batting, extras, fall of wickets, and bowling scorecard |
| [`05-commentary-desktop.png`](screenshots/05-commentary-desktop.png) | Ball-by-ball commentary stream with filter pills (`Wickets`, `Boundaries`, `Extras`) |
| [`06-ask-ai-voice-highlights-desktop.png`](screenshots/06-ask-ai-voice-highlights-desktop.png) | Ask AI input, Voice mic button, `Local stats` badge, Innings highlights (k-NN badges), Runs-by-over chart |
| [`07-demo-live-mobile.png`](screenshots/07-demo-live-mobile.png) | Mobile (`390×844`) responsive Overview, wicket alert control, deliveries, crease, chat & predictions |
| [`08-ask-ai-mobile.png`](screenshots/08-ask-ai-mobile.png) | Mobile (`390×844`) Ask AI, Voice controls, Innings highlights & over bar drill-down |

---

## 7. Known Limitations

1. **AI commentary is template-based**, not generative LLM text; it trades prose variety for deterministic numerical accuracy and zero remote inference latency.
2. **Gemini fallback (`GEMINI_API_KEY`)** is optional and unset locally; live Gemini responses await setting a valid key on the host.
3. **Redis pub/sub (`REDIS_URL` / `ioredis`)** is optional and tested via mocks/single-process probes; real multi-instance deployment requires provisioning a live Redis instance (starting single-instance on free hosting).
4. **Web Push browser delivery** has local VAPID keys generated in git-ignored `backend/.env` and passes automated subscription tests, while end-to-end push delivery requires HTTPS hosting and explicit user browser permission.
5. **Voice Ask AI** relies on Chromium Web Speech API availability and microphone permission.

---

## 8. Feature & Competition Compliance Matrix

*Note: An official India AI Open Round 2 scoring rubric PDF is not present in this repository; compliance below maps verified implementation & test criteria against the requested technical specifications without assuming unverified external criteria.*

| Capability Area | Verification Status | Notes |
| --- | --- | --- |
| Authentication, RBAC (`FAN` / `ADMIN`), `AuthSession` revocation | Verified Locally (`test`, `extra.cjs`) | Interactive `admin:first` ready for production |
| Live Manual Scoring, UNDO & Looping T10 Demo | Verified Locally (`test`, `extra.cjs`, `restart.cjs`) | Deterministic demo seed script `seed:demo` ready & PGlite-tested |
| Real-Time WebSockets, Ordering & Reconnection Replay | Verified Locally (`50` users, `500/500`, `0` lost) | Hosted WSS + load test pending deploy & approval |
| Live Predictions, Quiz, Leaderboard & Partial-Over `VOID` | Verified Locally (`test`, `room.test.js`) | Coalesced `$transaction` settlement |
| Moderated Fan Chat (Multinomial NB + Rate Limit) | Verified Locally (`extra.cjs`, `ui.cjs`) | `422` block / `429` burst / zero raw HTML |
| Ask AI (Local TF-IDF + Player NLU + Optional Gemini `/ask`) | Verified Locally + Mock Gemini | UI status badges clear; live Gemini awaits `GEMINI_API_KEY` |
| k-NN Innings Highlights, Commentary & Voice Controls | Verified Locally (`ui.cjs`, screenshots) | Voice mic tested via presence + mock hook; Chromium speech API in live browser |
| Offline Scorecard (`sessionStorage`) & PWA Service Worker | Verified Locally (`ui.cjs`) | Reload offline scorecard verified `true` |
| Neon PostgreSQL Migrations & Safety | Verified (`7/7` applied) | Zero destructive operations run on Neon |
| Public HTTPS Hosting & Submission Entry | **PENDING** | Awaiting Railway/Render deploy, `admin:first`, and user final confirmation |
