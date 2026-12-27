# krikbuzz-live
AI-powered real-time cricket match centre

Krikbuzz Live combines a React and Vite frontend with an Express server,
Prisma, Neon PostgreSQL and WebSockets. Fans can follow fixtures and
favourite teams, view live scores, review scorecards and filter commentary.
Admins manage squads, prepare playing XIs and record match events. The
scoring engine supports T10, T20, ODI and Test matches.

Live production app: **[krikbuzz-live-production-55d0c841.up.railway.app](https://krikbuzz-live-production-55d0c841.up.railway.app)**

[GitHub source](https://github.com/KSiraswa/krikbuzz-live) · [Release evidence and judge checklist](FINAL_SUBMISSION.md)

For a database-independent rehearsal, run `node scripts/local-demo.js` after building. Open the printed signup link, register a temporary account, and optionally confirm `GRANT` at the local prompt. The loopback server uses an isolated PostgreSQL database in memory and loads the two squads and T10 setup. Ctrl+C ends the demo and discards that local state.
The demo replays a recorded T10 game every two seconds, one delivery at a time.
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

Choose one deployment target. Use the repository root as the service
directory and keep a single running instance for live notifications.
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
Before routing traffic to any environment, check migration status (`npm run db:status --prefix backend`),
apply pending migrations if any (`npm run db:deploy --prefix backend`), confirm `/api/ready`
returns 200 and verify a signed-in match page reports **Connected**. To roll back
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
