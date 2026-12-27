# Krikbuzz Live — Competition AI & Product Walkthrough (15–20 Minutes)

---

## 1. Introduction (2 Minutes)

- **Project Name:** **Krikbuzz Live** — AI-powered real-time cricket match centre.
- **Problem Statement:** Live sports apps need sub-second score delivery, strict role-safe scoring integrity, moderated community engagement, and accessible match insights without failing or hallucinating when external AI APIs are slow, costly, or offline.
- **Proposed Solution:** A single-origin React + Express + Neon PostgreSQL + WebSocket platform pairing an atomic ball-by-ball cricket scoring engine (T10/T20/ODI/Test) with **zero-dependency local ML models** (Naive Bayes moderation, TF-IDF + cosine similarity Q&A, nearest-example commentary, k-NN highlight ranking), optional Gemini API fallback, free points-only live fan predictions, and offline PWA scorecards.
- **Target Users:**
  - **Cricket Fans:** Follow live fixtures and starred teams, watch real-time scorecards & filtered commentary, chat safely, compete in free live over/match predictions & rules quizzes, and ask natural-language or voice questions.
  - **Match Admins / Scorers:** Manage squads and versioned playing XIs, record toss/openers, score every delivery/extra/wicket/undo atomically, and trigger/simulate demo playback.
- **Key Differentiators:**
  1. **Zero-hallucination grounded AI:** Local classifiers only choose topic intent or emphasis; every statistic comes directly from persisted `ScoreEvent` projections.
  2. **AI fault isolation:** Scoring commits and `/matches` / `/score` / `/report` never fail even if the commentary model throws or Gemini times out.
  3. **Deterministic WebSocket replay:** Reconnecting clients pass `?since=<seq>` and replay missed balls sequentially before receiving `SUBSCRIBED`.
  4. **Points-only fair Fan Challenge:** Predictions lock before outcomes start and auto-settle from actual match events (with `UNDO` rollback safety).

---

## 2. System & AI Architecture (2 Minutes)

```mermaid
flowchart TB
  subgraph Client["Browser (React 19 + Vite + PWA)"]
    UI["Match Centre / Live Score / Ask AI / Fan Room"]
    Voice["Web Speech API (SpeechRecognition)"]
    LocalAsk["Local TF-IDF + Cosine Intent & k-NN Highlights"]
    Offline["Service Worker Shell + sessionStorage Scorecard"]
    UI --> LocalAsk
    Voice --> UI
    UI --> Offline
  end

  subgraph Server["Node.js 24 + Express 5 + ws"]
    Auth["JWT + AuthSession DB Guard"]
    ScoreAPI["Scoring Engine (Serializable TX + UNDO)"]
    Demo["Deterministic Looping T10 Demo"]
    Room["Chat, Predictions, Quiz & /ask"]
    Lang["Local ML: Naive Bayes + Nearest-Example Commentary"]
    Gemini["Optional Gemini 2.5 Flash Fallback (3.5s timeout)"]
    WS["WebSocket /ws & /api/live"]
    Alerts["Optional VAPID Web Push"]
  end

  subgraph Data["Persistence & Scaling"]
    Neon["Neon PostgreSQL (Prisma 7)"]
    Redis["Optional Redis Pub/Sub Relay"]
  end

  UI -->|HTTPS REST| Auth
  Auth --> ScoreAPI
  Auth --> Room
  Room --> Lang
  Room -.->|If GEMINI_API_KEY set| Gemini
  WS <-->|Ordered Replay & Live Push| UI
  ScoreAPI --> Neon
  Room --> Neon
  Demo --> Neon
  WS <-->|Optional Multi-Instance| Redis
```

---

## 3. Live Demonstration Script (8–10 Minutes)

> *Adjust pacing to 15 minutes total by using the pre-built T10 demo for real-time updates plus a quick 2-minute manual Admin fixture.*

### Part A — Auth, Match Centre & Real-Time Updates (2 min)
1. **Registration & Login (`/signup`, `/login`):**
   - Sign up as a Fan (`role` is always forced server-side to `FAN`; Admin requires `npm run admin:first`).
2. **Live Match Centre (`/`):**
   - Point out the **Connected** status badge (`/api/live` WebSocket), **My teams** priority stars (`localStorage`), and the always-live **T10 Demo (`Kochi Waves vs Jaipur Suns`)** card.
3. **Live Scoreboard (`/matches/demo/live`):**
   - Show deliveries arriving automatically every 2 seconds (`ws://` / `wss://` on `/ws?matchId=demo`), updating runs, wickets, overs, run rate, recent balls, and batters/bowler tables.
4. **Ball-by-Ball Commentary (`/matches/demo/commentary`):**
   - Filter by **Wickets**, **Boundaries**, and **Extras**; click **Earlier deliveries** to demonstrate paginated history.
5. **Admin Scoring & Fan Synchronization *(optional separate Admin tab)*:**
   - As Admin, open a `READY` fixture, click **Start match**, score a `4`, a `WIDE`, and a `WICKET`, show the Fan tab updating immediately, then click **Undo last action** to show atomic revision rollback.

### Part B — Live Fan Predictions, Leaderboard & Moderated Chat (3 min)
6. **Free Live Fan Predictions (`/matches/demo/live` -> Around the ground):**
   - Submit a **Match winner** pick (if Innings 1) and a **Next Over runs** bracket (`0–5`, `6–10`, `11+`).
   - Show the pick immediately locking (`Locked: ... · Pending outcome`), then note how attempting duplicate or post-start submissions returns `409` and Admin accounts see disabled buttons (`403`).
7. **Automatic Settlement & Leaderboard:**
   - As the over completes (~12 seconds on demo), show the prediction automatically settling (`Correct (+1 pt)` or `Missed`) and updating the combined **Match leaderboard** alongside **Scoring quiz** points.
8. **Fan Chat & AI Moderation:**
   - Post `"You are amazing!"` -> accepted (`201`) and broadcast live.
   - Post `"<b>Great shot!</b>"` -> safely rendered as literal text (no XSS).
   - Post `"You are an idiot"` or `"Nobody likes you"` -> rejected with HTTP `422` (`"Please keep the conversation respectful."`).

### Part C — Ask the Match, Voice, Summaries & Highlights (3 min)
9. **AI Match Summary & Top Three Highlights (`/matches/demo/insights`):**
   - Show the **Innings recap** (score, run rate, chase target, top batter, top bowler) and **Innings highlights** showing up to 3 k-NN ranked moments with grounded reason pills (`Key wicket`, `Maximum (6)`, `Boundary (4)`).
   - Click bars in **Runs by over** to inspect legal and illegal balls in any of the latest 10 overs.
10. **Natural-Language & Player Queries:**
    - Ask: `"What is the current score?"`, `"What is their run rate?"`, `"Who scored the most runs?"`, `"Who bowled best?"`, `"How many sixes were hit?"`, `"What is the current required run rate?"`, `"Summarize the innings."`, `"Show the top three highlights."`.
    - Ask player-specific stats (using exact XI names, e.g., `"What is Arun Nair's strike rate?"` or `"What is Karan Pal's economy rate?"`).
    - Ask unsupported questions (`"How many sixes did Sachin hit?"`, `"Weather in Spain?"`, `"What was the run rate yesterday?"`) to show explicit refusal with zero invented stats.
11. **Voice Question (`Ask by voice`):**
    - Click the microphone icon (Chrome/Edge over HTTPS or `localhost`) and speak: *"Hey Krikbuzz what is the current score?"* -> show live transcription and grounded answer.

### Part D — Offline Scorecard, Reconnection & Notifications (2 min)
12. **WebSocket Reconnection & Offline Scorecard (`/matches/demo/scorecard`):**
    - Visit **Scorecard** so `sw.js` caches the app shell and `sessionStorage` caches the sanitized scorecard.
    - Toggle Chrome DevTools **Offline** and reload -> show **Offline scorecard** rendering cleanly without API errors.
    - Go back online and click **Retry connection** -> show **Connected** resuming and missed deliveries replayed via `?since=<seq>`.
13. **Wicket Push Notifications *(if VAPID keys configured)*:**
    - Click **Get wicket alerts** on Overview and show notification prompt/subscription flow.

---

## 4. Technical AI Explanation (3 Minutes)

1. **Why Multinomial Naive Bayes (`backend/language.js`)?**
   - Ultra-fast (`< 1 ms`), deterministic, zero external latency, and interpretable. It combines Unicode NFKC + leetspeak normalization (`0/1/3/@/$` and intra-word `!`), explicit directed-abuse patterns, and Laplace-smoothed log-likelihood ratios while excluding common pronouns (`you`, `are`, `the`, `your`) so praise like *"You are a legend"* is not misclassified.
2. **How TF-IDF + Cosine Similarity Classifies Intent (`frontend/src/questionModel.js`):**
   - Questions are normalized (expanding contractions like `what's`/`they're` and cricket synonyms like `batsman`->`batter`), conversational filler words are stripped via `stop`, and unigram + bigram terms are weighted by IDF (`1 + log((N + 1) / (df + 1))`) so rare discriminating words (`wicket`, `partnership`, `economy`, `biggest`) outweigh frequent words (`runs`).
   - Cosine similarity scores the query against labelled intent phrases across 17 topics; answers only fire when `best >= 0.45` and `best - next >= 0.05`. Unrecognized content words force safe rejection (`null`) rather than guessing an unrelated topic.
3. **Nearest-Neighbour Commentary (`backend/language.js`):**
   - *Important distinction:* Commentary is **not** a large generative LLM. Each ball is mapped to a 5D feature vector (`[totalRuns, isWicket*8, isExtra*7, isLegalOverEnd*6, isChase*9]`), matched to its nearest labelled emphasis (`score`, `boundary`, `dismissal`, `extra`, `over`, `chase`), and combined with context-aware templates inserting only recorded names and numbers.
4. **k-NN Highlight Ranking (`frontend/src/matchInsights.js`):**
   - Each delivery is embedded as `[totalRuns, isBoundary, isWicket, isFinalDelivery]` and scored via inverse-distance weighted `k = 3` nearest neighbours (`weight = 1 / (1 + d^2)`) against 11 labelled editorial examples, prioritizing innings finishers, wickets, sixes, and fours.
5. **Grounding, Hallucination Prevention & Failure Isolation:**
   - Local classifiers only pick a **topic** or **emphasis**, never generate numbers. All stats are computed deterministically from the persisted `ScoreEvent` state.
   - If `GEMINI_API_KEY` is configured on the server (`backend/gemini.js`), `/ask` calls Gemini only for unmatched open-ended match questions with a compact scorecard JSON, `3.5s` timeout, strict `"UNSUPPORTED"` guard, and automatic local fallback.
   - Commentary failures (`try/catch` in `match-reports.js`, lazy getters in `demo.js`) never affect live scoring or API availability.

---

## 5. Technical Judge Q&A (30 Questions & Answers)

### AI Algorithms & Accuracy
1. **Q: Do you use an external LLM or local AI?**
   A: Local ML/NLP models run all core AI features with zero API keys (Naive Bayes moderation, TF-IDF cosine intent classifier, nearest-example commentary, k-NN highlight ranker). Gemini (`backend/gemini.js`) is strictly optional via `GEMINI_API_KEY`.
2. **Q: Is your ball-by-ball commentary generated by a generative LLM?**
   A: No. It uses a 5-feature nearest-neighbour emphasis selector plus deterministic context-aware templates grounded in the delivery record. We explicitly disclose this rather than claiming LLM generation.
3. **Q: How does TF-IDF prevent common words like "runs" from confusing questions?**
   A: IDF down-weights terms that appear across many topics (`runs`, `ball`) and up-weights topic-specific unigrams/bigrams (`partnership`, `run rate`, `last wicket`, `biggest over`).
4. **Q: Why use a confidence margin (`best - next >= 0.05`) in `questionModel.js`?**
   A: When two topics tie closely, guessing risks returning wrong match stats. Requiring both a floor (`0.45`) and a separation margin ensures ambiguous prompts fall back to a polite clarification prompt.
5. **Q: How do you stop unsupported questions like "How many sixes did Sachin hit?" from returning team totals?**
   A: `extractPlayerQuery()` identifies the named player and verifies them against both teams' playing XIs before classification; absent players receive `"No matching player in these teams..."`, and `questionModel.js` rejects unrecognized content words.
6. **Q: How does the k-NN highlight ranker pick the top 3 balls?**
   A: It embeds each delivery into `[total, boundary, wicket, finalDelivery]`, weights the 3 nearest labelled examples by `1 / (1 + weightedDistance)`, picks the top 3 distinct deliveries, and displays them in chronological order.
7. **Q: How did you fix second-person false positives in chat moderation?**
   A: By adding positive second-person training phrases (`"You are amazing"`, `"You are a legend"`), removing neutral pronouns/auxiliaries (`you`, `are`, `the`, `re`) from Naive Bayes likelihood sums, and matching explicit directed-abuse patterns separately.
8. **Q: How does optional Gemini integration avoid hallucinations?**
   A: It receives only compact JSON from the authenticated match report, is instructed to answer strictly from that JSON or reply `UNSUPPORTED`, has a `3.5s` `AbortSignal.timeout`, and outputs containing `undefined`/`NaN`/`null` or errors fall back to the local response.
9. **Q: What happens if the commentary model or Gemini fails mid-match?**
   A: Scoring writes (`POST /score`) never call commentary or Gemini. Report generation wraps `language.commentary` in `try/catch` and falls back to factual `describe()`, and `demo.js` builds commentary lazily.
10. **Q: How does Voice Ask work across browsers?**
    A: `MatchAssistant.jsx` uses standard `window.SpeechRecognition || window.webkitSpeechRecognition` (`en-IN`), discloses browser speech service usage, handles microphone denial errors gracefully, and hides the button on browsers without Web Speech support.

### System Architecture & Real-Time WebSockets
11. **Q: Why serve frontend, REST API, and WebSockets from one origin/port?**
    A: Single-origin deployment eliminates CORS complexity, allows strict `default-src 'self'` CSP, simplifies reverse-proxy routing on Railway/Render, and ensures `/ws` and `/api/live` upgrade cleanly.
12. **Q: How do WebSockets recover missed balls after a brief disconnect?**
    A: Clients pass `?since=<lastSeq>` on `/ws`. Before sending `SUBSCRIBED`, `attachLive()` runs `drain()` to replay all missing balls (`seq > since`) sequentially from PostgreSQL without interleaving new live events.
13. **Q: How do you prevent WebSocket slow-client memory blowups?**
    A: Each socket has `maxPayload: 4096`, checks `socket.bufferedAmount > 1 MB` (closing slow consumers with `1013`), and runs a `30s` ping/pong heartbeat that terminates dead sockets.
14. **Q: How does the app scale beyond one backend instance?**
    A: Setting `REDIS_URL` activates `backend/relay.js` (`ioredis` Pub/Sub) to broadcast `publish`, `chat`, `revoke`, and `advance` events across instances. If Redis disconnects, instances close live sockets with `1012` so clients reconnect and replay from PostgreSQL.
15. **Q: Why isn't Redis required for single-instance deployment?**
    A: `createRelay()` returns `null` when `REDIS_URL` is absent, keeping free-tier deployments on Railway/Render simple and zero-cost.

### Database Design, Scoring & Prediction Consistency
16. **Q: How is live cricket scoring protected from concurrent admin clicks?**
    A: `POST /api/matches/:id/score` runs inside a PostgreSQL `Serializable` transaction checking optimistic `version === last.version` (`409` on mismatch or `P2002`/`P2034`).
17. **Q: How does `UNDO` work without deleting audit history?**
    A: Every action appends a new `ScoreEvent` row with an immutable snapshot and `undoVersion` pointer. `UNDO` appends a new `ScoreEvent` restoring the prior snapshot, and `activeEvents()` reconstructs active deliveries excluding undone branches.
18. **Q: How does the `demo` match stay live across server restarts without database writes every 2 seconds?**
    A: `DemoStream` persists `startedAt`, `actions`, and admin `advances`. On any restart, `demo.js` compiles the 131 frames and computes the exact continuous sequence from wall-clock elapsed time.
19. **Q: How are live fan predictions locked before outcomes occur?**
    A: `MATCH_WINNER` closes at the end of Innings 1; `OVER` predictions check both `balls` and `row.recent` so any legal or extra delivery in that over immediately locks submissions (`409`).
20. **Q: What happens if a Fan tries to submit duplicate predictions or spoof `points`?**
    A: `POST /predictions` requires exact 2-key schemas (`400` on unexpected `points`), enforces `(matchId, userId, target)` uniqueness in PostgreSQL (`409`), restricts entries to `FAN` (`403` for Admin), and computes points strictly server-side.
21. **Q: What if an Admin hits `UNDO` after a prediction settles?**
    A: `settlePredictions()` re-evaluates existing rows on `POST /score` and `GET /leaderboard`; if `UNDO` reverts the deciding over completion or match result, affected predictions reset to pending (`settledAt: null`) until the event completes again.

### Security, Auth & Performance
22. **Q: How are JWTs invalidated on logout?**
    A: Every login/signup creates an `AuthSession` row (`id = jti`). `verifySession()` queries PostgreSQL on every request, and `/logout` sets `revokedAt` and closes active WebSockets/alerts for that session.
23. **Q: Why store JWTs in `sessionStorage` instead of `localStorage` or unguarded cookies?**
    A: `sessionStorage` scopes tokens to the browser tab and clears automatically when closed; strict CSP + React JSX escaping prevent XSS, and tokens never appear in URLs or `sw.js` caches.
24. **Q: How do you prevent SQL injection and XSS?**
    A: All SQL uses Prisma typed queries or parameterized `$queryRaw` tagged templates (no string concatenation), input IDs validate strictly via `isUUID`, and React escapes all chat/player/team strings cleanly.
25. **Q: How do you protect login and chat from spam/abuse?**
    A: `express-rate-limit` limits signup/login (`20` / 15 min) behind verified `TRUST_PROXY_HOPS`, and `POST /chat` uses `SELECT ... FOR UPDATE` on the user row inside a transaction to enforce `<= 5` messages per `10s`.
26. **Q: What local load performance have you measured?**
    A: In `load.cjs`, 50 distinct authenticated WebSocket clients received 500/500 scheduled deliveries across a loop boundary with `55 ms` median, `115 ms` p95, and `116 ms` max loopback latency, zero missing/duplicate/out-of-order messages, and exact reconnect replay.

### Offline Support, Deployment & Limitations
27. **Q: How do you ensure authenticated API data isn't leaked by the Service Worker?**
    A: `frontend/sw.js` explicitly skips all `/api/*` requests and any request carrying `Authorization`. Only public shell assets (`/`, `/assets/*`, icons, manifest) are cached; sanitized scorecard views stay tab-scoped in `sessionStorage` and wipe on logout.
28. **Q: Why did you add `192x192` and `512x512` PNG icons to `manifest.webmanifest`?**
    A: Chromium/Android PWA installability checks require PNG icons at `192x192` and `512x512` alongside the SVG icon.
29. **Q: What are the current known limitations?**
    A: Voice Ask (`SpeechRecognition`) only works in Chromium browsers over HTTPS/`localhost`; Wicket Push requires `VAPID_*` keys (stored in memory per instance); local commentary uses bounded templates rather than an LLM unless Gemini is enabled for `/ask`; and offline recovery covers the cached Scorecard/Live views only (`sessionStorage`).
30. **Q: What future improvements would you add next?**
    A: Persist Web Push subscriptions in PostgreSQL for multi-instance durability, add ball-by-ball win-probability curves, support multi-language commentary/Q&A, and add an automated CI pipeline against Neon branch previews.

---

## 6. Backup Localhost Demonstration Plan

If public hosting or internet connectivity drops during judging:

1. **Start production build locally:**
   ```sh
   npm start
   ```
   Open `http://127.0.0.1:5000` (if Neon internet is also down, run `node scripts/browser-check.js` or a local PostgreSQL/PGlite harness).
2. **Offline vs. Internet-Dependent Features:**
   - **Works 100% locally (with local/Neon DB):** Auth, Admin scoring, `demo` live WS updates, Live Predictions & Quiz, Moderated Chat, Ask AI (TF-IDF + k-NN), Match Summaries, Highlights, and Offline Scorecard caching.
   - **Requires Internet / Browser Cloud Services:** Neon remote PostgreSQL (unless pointed to local PostgreSQL), Chrome/Edge `SpeechRecognition` (uses browser vendor cloud speech service), optional `GEMINI_API_KEY` fallback, and browser Web Push services (FCM/Mozilla/Apple/WNS).
