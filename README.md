# krikbuzz-live
AI-powered real-time cricket match centre

Krikbuzz Live combines a React and Vite frontend with an Express server,
Prisma, Neon PostgreSQL and WebSockets. Fans can follow fixtures and
favourite teams, view live scores, review scorecards and filter commentary.
Admins manage squads, prepare playing XIs and record match events. The
scoring engine supports T10, T20, ODI and Test matches.

Live production app: **[krikbuzz-live-production-55d0c841.up.railway.app](https://krikbuzz-live-production-55d0c841.up.railway.app)**

[GitHub source](https://github.com/KSiraswa/krikbuzz-live) · [Release evidence and judge checklist](FINAL_SUBMISSION.md)

## Test logins

| Role | How to sign in | What to try |
| --- | --- | --- |
| Fan, self-service | Open [Create an account](https://krikbuzz-live-production-55d0c841.up.railway.app/signup) in an incognito window. Enter a name, an unused email you control and a unique password of at least eight characters. Signup signs you in immediately. | From **Match centre** choose the looping T10 demo, then **Scorecard** and **Ask AI → Match summary**. No developer action or API key is needed. |
| Fan, dedicated reviewer | At [Log in](https://krikbuzz-live-production-55d0c841.up.railway.app/login) use `krikbuzz.judge.2026@example.org` with the password supplied privately to authorized reviewers. If you have no password, use the self-service route above. | Follow the replay, inspect ball commentary and ask “How many runs did Ravi make?” This account has no scoring permissions. |
| Admin, isolated rehearsal | Run the local setup below. Register `scorer@example.org` with your own throwaway password in that temporary instance. Enter the same email at the local terminal prompt and type `GRANT`. Refresh the browser. | Choose **Admin → Scoring → Start match** on the local Emerald fixture. No production Admin credentials are distributed. |

Sessions are tab-scoped. Sign in before opening a protected link in the same tab. Use **Account → Log out** to end a session.

## Setup instructions

### Local rehearsal without external services

Use Node.js 24 and npm. From a new checkout run the following in the repository root.

```sh
npm ci
npm run setup
npm run build
node scripts/local-demo.js
```

Open the printed signup URL and follow the local Admin steps above. The loopback server applies the migrations to in-memory PostgreSQL via PGlite and prepares two squads and a T10 fixture. A second browser profile can register a Fan account. Ctrl+C discards that local state. No environment file is needed for this path.

### Persistent database and .env.example

For a fresh development database, complete the install and build steps above, then copy [`.env.example`](.env.example) to `backend/.env` **only if that private file does not exist**. Set `DATABASE_URL` to your own pooled Neon connection string and `JWT_SECRET` to a new random secret of at least 32 characters. Leave optional integrations blank unless configured. Never put secrets in frontend variables.

```sh
npm run db:status --prefix backend
# Only for a new database or reviewed pending migrations
npm run db:deploy --prefix backend
npm run db:check --prefix backend
npm start
```

Visit [localhost on port 5000](http://127.0.0.1:5000). For new installations only, see [first Admin setup](backend/README.md#first-admin). The hosted instance already has an Admin and a prepared fixture.

## Feature status

| Capability | Evidence and limits |
| --- | --- |
| Public Fan journey | Verified fresh Chrome signup and login, connected replay, changing score, scorecard, Ask AI summary and logout. Anonymous visitors see a welcome page and can register. |
| Manual scoring and corrections | Verified in isolated Chrome. The hosted manual match was left READY with both XIs, toss and openers configured. |
| WebSockets, history, commentary, chat, quiz and free predictions | Covered by the earlier [verification report](AUDIT_REPORT.md), including reconnect, moderation, settlement and leaderboard checks. |
| Local AI | Question classification, player lookup, summaries, highlights and refusal for missing players were tested. These checks cover selected examples. |
| Mobile, PWA and offline | Responsive layouts, Chrome installability checks and local offline scorecard recovery passed. Actual installation depends on the device. |
| Optional services | Live Gemini, production Redis, real microphone transcription and device push delivery remain unverified. Voice tests used a substitute recognizer. |

## AI usage log

This is a task-level development record based on the handoff, repository revisions and verification runs. The tool names here identify development assistance. Product behavior is documented under [Ask Krikbuzz](#ask-krikbuzz).

| Phase | Development assistant and work | How the result was checked |
| --- | --- | --- |
| Initial implementation | OpenAI Codex helped build the React and Express application, Prisma-backed authentication, role checks, event-based scoring and live match views. | Database integration tests, scoring rules and browser journeys exercised these paths. |
| Continuation | Google Antigravity continued the existing codebase, including AI integration, release preparation, walkthrough material and the initial first-Admin timeout fix. | The return handoff was inspected at [953168f](https://github.com/KSiraswa/krikbuzz-live/commit/953168f). The previous timeout reproduced on a read-only transaction. |
| Release and review | Codex verified the timeout, tightened CLI diagnostics and seed conflict checks, added browser checks, reviewed model descriptions against source, and rehearsed the five-minute presentation. | The earlier release passed 71 tests. A separate incognito review verified the deployed Fan path and checked the unstarted production match. |

The [Emerald Strikers vs Crimson Royals fixture](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/790c4be3-dca4-4366-b75b-4b429cb92e6e/live) is the prepared production T10 for [manual scoring and the five-minute presentation](AI_WALKTHROUGH.md#five-minutes). The separate [Kochi Waves vs Jaipur Suns replay](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/demo/live) advances by one recorded delivery every two seconds.
The Overview page includes match chat, free live predictions and a scoring quiz.

## Project documentation

- [Architecture guide](ARCHITECTURE.md) — system layers, Mermaid diagram, Neon schema and AI pipeline.
- [API documentation](API_DOCUMENTATION.md) — REST endpoints, WebSocket protocol and error codes.
- [Deployment guide](DEPLOYMENT.md) — Railway/Render setup, environment variables and Neon migration steps.
- [AI walkthrough](AI_WALKTHROUGH.md) — 5, 10 and 15–20 minute presentations, AI explanations and 38 judge questions.
- [Audit report](AUDIT_REPORT.md) — test results, load measurements and verification limits.
- [Final submission](FINAL_SUBMISSION.md) — competition submission checklist and verified status.

## Production release

Use Node.js 24 from the repository root. Configure `DATABASE_URL` and a
random `JWT_SECRET` of at least 32 characters in the hosting environment
or in your Git-ignored `backend/.env` for local use. Refer to the
[database setup guide](backend/README.md) for migration checks and the
first Admin account. Never put secrets in frontend variables.

```sh
npm ci
npm run release
npm run test:browser
npm start
```

The release command installs locked backend and frontend dependencies,
generates Prisma Client, builds React, checks lint and runs the automated
test suites. It does not apply migrations. The separate browser test uses
installed Chrome and an in-memory PostgreSQL database. It exercises the
production server with temporary accounts, live updates and score corrections.

Open [the app](http://localhost:5000) on the default port. Set `HOST` to
`127.0.0.1` for a loopback-only preview. Use `PORT` to change the port.
Production serves the frontend, API and WebSocket upgrades on one port.
`GET /api/health` checks HTTP liveness. `GET /api/ready` checks database
access and core tables, caches the status for five seconds and responds
with 503 when unavailable.

### Hosting

Railway is the verified public host on 27 December 2026. Its trial alone
does not cover 31 January 2027. The [Render Free Blueprint](https://render.com/deploy?repo=https://github.com/KSiraswa/krikbuzz-live)
is a prepared alternative pending workspace authorization and live checks.
See the [hosting decision and verification steps](DEPLOYMENT.md#availability-through-31-january-2027)
before choosing the competition link.

Both hosts can use the existing Neon database. Use one hostname for the
scorer and all viewers during a demonstration. Each process has its own live
connections and there is no shared relay configured in the Blueprint.
Use the repository root as the service directory and one instance per host.
Route HTTPS and WebSocket upgrades for both `/ws` and `/api/live` to the same host, preserving the host
header. Set `TRUST_PROXY_HOPS` only for the verified number of trusted
reverse proxies on every path to Express. Direct connections default to
zero. See [Express proxy configuration](https://expressjs.com/en/guide/behind-proxies/).

- [Render Blueprint](https://render.com/docs/blueprint-spec) uses
  [render.yaml](render.yaml). It prompts for the Neon URL and generates
  a fresh signing secret. Automatic redeploys are disabled. Confirm the
  single-proxy setting before deploying.
- [Railway](https://docs.railway.com/config-as-code/reference) uses
  [railway.json](railway.json). Supply the Neon URL, an independent signing
  secret and the appropriate proxy setting as service variables.

Both configurations use `npm run release` and `node backend/production-server.js`.
All 7 Prisma migrations (including the additive `20261227090000_match_room` and
`20261227120000_fan_predictions` migrations for demo, chat, quiz and live
prediction tables) are applied on the project's Neon database (`silent-tree-89738070`).
For this second host, skip migration, seed and Admin creation. Confirm
`/api/ready` returns 200 and verify a signed-in replay reports **Connected**. To roll back
this release, redeploy the last working application revision and leave the
new tables intact. An idempotent demo fixture seed script (`npm run seed:demo --prefix backend`)
is also available for non-destructive match seeding when approved.

### Optional environment variables

The core application runs on a single instance with only `DATABASE_URL` and
`JWT_SECRET` (plus `TRUST_PROXY_HOPS=1` behind Render or Railway proxies):

- **Wicket push notifications (`VAPID_*`):** Generate keys with
  `npx web-push generate-vapid-keys --prefix backend` and set `VAPID_SUBJECT`
  (e.g. `mailto:admin@example.com`), `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
  When unset, the wicket alert opt-in button stays hidden without affecting scoring.
- **Multi-instance WebSocket relay (`REDIS_URL`):** Set `REDIS_URL` when running
  more than one backend instance so live scores, chat, demo advances and
  session revocations fan out across instances. Single-instance deployments do
  not require Redis.
- **Optional Gemini Q&A fallback (`GEMINI_API_KEY`, `GEMINI_MODEL`):** By
  default, Ask Krikbuzz runs completely locally without an external AI key.
  If `GEMINI_API_KEY` is configured, unclassified match questions are sent
  with compact match statistics and player names. The request times out after
  3.5 seconds. Local answers remain available during provider failures.

## Ask Krikbuzz

Sign in and open **Ask AI** on a live or finished fixture. Pick an innings
to see a recap and a chart of its latest ten overs. Select a bar to review
the deliveries, including wides and no-balls. Try these questions, click the
microphone icon to ask by voice (in supported Chromium browsers), or ask about
a player using their full name or an unambiguous first name/surname (for
example runs, strike rate, boundaries, wickets or economy).

- Who scored the most runs?
- Who took the last wicket?
- How many runs do they need?
- What's the current partnership?
- Which over had the most runs?

Answers follow the selected innings. **Match summary** and **Who won?**
cover the whole match. Live revisions, including scoring corrections,
refresh the answer. Switching innings clears the question.

The interactive assistant runs locally in the browser by default. A nearest-neighbour
classifier uses TF-IDF weights for words and word pairs to match English questions
and safe cricket paraphrases against labelled examples in `frontend/src/questionModel.js`.
The topic selects a deterministic calculation in `frontend/src/matchInsights.js` using
the same authenticated match report as the scorecard. For unclassified questions,
the UI calls `POST /api/matches/:id/ask`, which uses optional server-side `GEMINI_API_KEY`
fallback when configured. Status badges clearly distinguish **Local stats**, **Gemini fallback**,
**Grounded answer**, **Unsupported question** and **AI service unavailable**. The UI also
highlights up to three distinct recorded deliveries per innings ranked by local k-NN importance
with grounded reason badges. The [API guide](backend/README.md) explains the local models.

The local classifier covers bounded cricket topics and player statistics from the
selected match. Ambiguous first-name matches prompt you to pick a specific player,
absent players are declined without falling back to team totals, and unsupported
topics return clear guidance rather than fabricated scores. The top bowler is
ranked by wickets credited, excluding run outs. Tied players share the
lead. The biggest over includes extras and selects the earliest tie.

## Development

See the [backend setup and API guide](backend/README.md) for Node.js,
Neon and authentication setup. Run `npm start` in `backend` and
`npm run dev` in `frontend`. Restart Express after updating the report
API so deliveries include the one-based `over` and the `legal` flag.

Run `npm test` in each directory. The frontend also provides
`npm run lint` and `npm run build`. Backend integration tests use a
temporary in-memory database.
