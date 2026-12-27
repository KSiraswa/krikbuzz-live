# krikbuzz-live
AI-powered real-time cricket match centre

Krikbuzz Live combines a React and Vite frontend with an Express server,
Prisma, Neon PostgreSQL and WebSockets. Fans can follow fixtures and
favourite teams, view live scores, review scorecards and filter commentary.
Admins manage squads, prepare playing XIs and record match events. The
scoring engine supports T10, T20, ODI and Test matches.

Try the [looping demo](http://127.0.0.1:5000/matches/demo/live) after signing in.
The demo replays a recorded T10 game every two seconds, one delivery at a time.
The Overview page includes match chat and a scoring quiz. See the
[audit report](AUDIT_REPORT.md) for test evidence and known limitations.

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
Before routing traffic, check migration status, confirm `/api/ready` returns
200 and verify a signed-in match page reports **Connected**. To roll back
this release, redeploy the last working application revision and leave the
new tables intact. The additive `20261227090000_match_room` migration creates
the demo, chat and quiz tables. Review and apply pending migrations before
starting the updated server.

## Ask Krikbuzz

Sign in and open **Ask AI** on a live or finished fixture. Pick an innings
to see a recap and a chart of its latest ten overs. Select a bar to review
the deliveries, including wides and no-balls. Try these questions or type
a player's full name as recorded in the playing XI.

- Who scored the most runs?
- Who took the last wicket?
- How many runs do they need?
- What's the current partnership?
- Which over had the most runs?

Answers follow the selected innings. **Match summary** and **Who won?**
cover the whole match. Live revisions, including scoring corrections,
refresh the answer. Switching innings clears the question.

The interactive assistant runs in the browser. A nearest-neighbour classifier uses
TF-IDF weights for words and word pairs to match English questions against
labelled examples in `frontend/src/questionModel.js`. The topic selects
a calculation in `frontend/src/matchInsights.js`. The app reads the same
authenticated report as the scorecard. It keeps questions in page memory
and requires no external AI service or API key. API callers can also
submit questions directly to the server using the authenticated `/ask`
endpoint. The UI highlights up to three distinct recorded deliveries per
innings. The [API guide](backend/README.md) explains the local models.

The classifier covers a limited set of cricket topics. It can misinterpret
unusual wording, and weak or ambiguous matches prompt a retry. Check the
scorecard or commentary for the underlying figures. The top bowler is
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
