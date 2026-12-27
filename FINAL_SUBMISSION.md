# Krikbuzz Live — Competition Submission Package

**Event:** India AI Open Round 2
**GitHub Repository:** `https://github.com/KSiraswa/krikbuzz-live` (`main`)
**Public Application URL:** `https://krikbuzz-live-production-55d0c841.up.railway.app`
**Deployed & Verified Commit Hash:** `afe3aa4216b266494ea648be510319cd571c7c4b` (`afe3aa4`, *(docs updated in subsequent release commit)*)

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

## 5. Verified Local & Live Production Test Evidence

### Local Build, Test & 50-Client Load Results (Isolated `@electric-sql/pglite` & Chromium)

| Suite / Probe | Scope & Result |
| --- | --- |
| **Build (`npm run build`)** | Exit `0` — Prisma Client generated + Vite production bundle + `sw.js` |
| **Unit & Integration (`npm test`)** | **68/68 passed** (`ESLint 0 errors`, `9/9` frontend, `55/55` backend on PGlite, `4/4` production release tests) |
| **Browser Verification (`npm run test:browser`)** | Passed desktop (`1280×900`) and mobile (`390×844`) responsive checks against production server |
| **Security Vulnerability Audit (`npm audit`)** | `0` vulnerabilities across root, `backend/`, and `frontend/` |
| **Supplemental Audit (`extra`, `localmodel`, `ui`, `restart`)** | All exited `0` (`AI isolation verified`, `0` mobile/desktop horizontal overflow, `offline reload true`, restart DB parity) |
| **Local 50-Client Load Test (`load.cjs`)** | **50** concurrent authenticated users, **500/500** WebSocket deliveries, **0** missing / **0** duplicate / **0** out-of-order, min **28 ms**, median **70 ms**, P95 **111 ms**, max **113 ms**, reconnect replay verified |

### Live Production Verification (`https://krikbuzz-live-production-55d0c841.up.railway.app`)

| Production Area | Observed Live Result |
| --- | --- |
| **HTTPS Endpoints & Deployed Release** | `/`, `/api/health` (`{"status":"ok"}`), `/api/ready` (`{"status":"ready"}`), `/manifest.webmanifest`, `/sw.js` all returned `200 OK` (`server: railway-hikari`, asset `/assets/index-2cozo9Ji.js` confirming `afe3aa4`, security headers active). |
| **Auth, RBAC & Session Revocation** | Anonymous `/api/matches` & `demo/report` -> `401`; Fan `/api/auth/signup` -> `201`, `/login` -> `200`, `/me` -> `200`, `/logout` -> `204` (`401` after revoke); Fan blocked on `/api/auth/admin` & `POST /api/teams` (`403`). |
| **Live Demo WSS & Reconnect Replay** | Direct `wss://.../ws?matchId=demo` emitted `SUBSCRIBED:6090`, `ball:6091`, `ball:6092`; reconnect `&since=6090` replayed `ball:6091..6095` + `SUBSCRIBED:6095`. Chromium connected (`wsErrors: []`, **Connected** pill active, score updated live). |
| **Predictions, Quiz & Leaderboard** | Quiz entry -> `201` (`correct: true`) & leaderboard points updated (`1`); open over prediction `OVER:47:2:7` -> `201` & settled automatically (`settledAt` timestamp recorded). |
| **Chat Moderation & Ask AI** | Abusive chat -> `422`, positive chat -> `201`. Ask AI returned `Local stats` for top scorer, unambiguous player `Ravi`, and match summary; `Unsupported question` for absent `Sachin` (`No matching player...`) and out-of-scope query; `3` ranked highlights (`Boundary (4)`, `Maximum (6)`, `Key wicket`); Voice mic button present. |
| **PWA, Offline Scorecard & Mobile** | SW registered/controlled (`apiCached: false`), `sessionStorage` snapshot saved; Chromium offline reload displayed `Offline scorecard` + batting table and recovered **Connected**; mobile (`390×844`) had `0` horizontal overflow across tabs (`pageErrors: []`). |
| **Production Inventory & Optional Env** | Live `GET /api/teams`, `players`, `matches` returned `0` custom teams/players/matches (`demo` only); `alerts` `hasPublicKey: false`; `GEMINI_API_KEY` unset; hosted 50-client script (`scripts/hosted-load-check.js`) ready & **awaiting approval**. |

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

*Note: An official India AI Open Round 2 scoring rubric file is not present in this repository; compliance below maps verified implementation & test criteria against the requested technical specifications without assuming unverified external criteria.*

| Capability Area | Verification Status | Notes |
| --- | --- | --- |
| Authentication, RBAC (`FAN` / `ADMIN`), `AuthSession` revocation | Verified Locally + **Verified Live** | `first-admin.js` cold-Neon `P2028` fixed (`maxWait: 15000`); awaiting operator email input |
| Live Manual Scoring, UNDO & Looping T10 Demo | Verified Locally (`test`, `ui`) + **Demo Verified Live** | Demo fixture script (`seed:demo`) ready & awaiting Neon approval |
| Real-Time WebSockets, Ordering & Reconnection Replay | Verified Locally (`50` users) + **WSS Replay Verified Live** | Hosted 50-client load script (`scripts/hosted-load-check.js`) awaiting approval |
| Live Predictions, Quiz, Leaderboard & Partial-Over `VOID` | Verified Locally + **Verified Live** (`OVER:47:2:7` settled) | Coalesced `$transaction` settlement |
| Moderated Fan Chat (Multinomial NB + Rate Limit) | Verified Locally + **Verified Live** (`422` block / `201` allow) | `0` raw HTML rendering |
| Ask AI (Local TF-IDF + Player NLU + Optional Gemini `/ask`) | Verified Locally + **Verified Live** | Live Gemini awaits optional `GEMINI_API_KEY` on Railway |
| k-NN Innings Highlights, Commentary & Voice Controls | Verified Locally + **Verified Live** | Live browser voice button verified; Chromium mic speech tested locally via test double |
| Offline Scorecard (`sessionStorage`) & PWA Service Worker | Verified Locally + **Verified Live** | Offline reload & reconnect recovery verified on Railway |
| Neon PostgreSQL Migrations & Safety | **Verified (`7/7` applied, `db:check` OK, `/api/ready` 200)** | Zero destructive operations run on Neon (`0` Admins, `1` non-test registered user) |
| Public HTTPS Hosting & Submission Entry | **Public URL Live** / Entry **PENDING Approval** | Awaiting `admin:first`, optional seed/load-test approval & final submission confirmation |

---

## 9. Final Submission Checklist

- [x] Code, tests, and walkthrough pushed to `KSiraswa/krikbuzz-live` (`main`)
- [x] Railway deployment online at `https://krikbuzz-live-production-55d0c841.up.railway.app` (`/api/health` & `/api/ready` 200)
- [x] Local Neon connectivity (`db:check` & `db:status` `7/7`) and live Fan auth, WSS + reconnect replay, demo scoring, chat moderation, Ask AI, predictions/leaderboard, PWA offline scorecard & mobile verified
- [ ] Run interactive `npm run admin:first --prefix backend` to promote your registered personal email to Admin
- [ ] *(Optional)* Approve running `npm run seed:demo --prefix backend` against production Neon and test Admin live scoring/UNDO on hosted UI
- [ ] *(Optional)* Approve running `node scripts/hosted-load-check.js https://krikbuzz-live-production-55d0c841.up.railway.app`
- [ ] Submit final competition entry with explicit user confirmation
