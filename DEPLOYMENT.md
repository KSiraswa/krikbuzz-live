# Krikbuzz Live — Production Deployment Guide

## 1. Platform Comparison (Railway vs. Render)

| Consideration | Railway (`railway.json`) | Render (`render.yaml`) |
| --- | --- | --- |
| **Config File** | [railway.json](railway.json) | [render.yaml](render.yaml) |
| **Build Command** | `npm run release` | `npm run release` |
| **Start Command** | `node backend/production-server.js` | `node backend/production-server.js` |
| **Healthcheck Path** | `/api/ready` (`healthcheckTimeout: 120`) | `/api/ready` |
| **`TRUST_PROXY_HOPS`** | `1` (set in Railway service variables) | `1` (preconfigured in `render.yaml`) |
| **WebSocket / Free Tier** | Supports persistent Node WebSockets while project credits/trial allow. | Free web service (`plan: free`) sleeps after 15 min idle and lacks interactive shell (run `admin:first` locally). |
| **Recommendation** | Preserve the submitted Railway URL if the plan and quota cover judging. Free services can sleep. | Consider the existing `render.yaml` before submission if the Railway allowance is insufficient. |

> Never commit secrets or purchase paid upgrades without explicit project approval. Keep a **single backend instance** initially (`1` replica) unless `REDIS_URL` is configured.

### Availability through 31 January 2027

The site passed live checks on 27 December 2026. The operator reported that the current trial is expected to expire on 26 January 2027, five days before the required end date. Usage can end it earlier. The current trial alone fails the coverage check. No hosting or plan change has been made.

1. Check Railway **Plans** and **Usage** for the workspace owning the deployed service. Record the trial end date, remaining allowance, reset date and projected spend. Check the [usage limit](https://docs.railway.com/pricing/cost-control) as well as the plan balance. Compare remaining credit against recent daily usage multiplied by days left in each billing cycle, allowing extra margin for judging traffic.
2. The [Railway trial and Free plan rules](https://docs.railway.com/pricing/free-plan) give a new trial at most 30 days or $5 of usage. Even a trial starting 27 December would expire by 26 January. For continuity at the same URL, check eligibility for Free, select it and redeploy before trial exhaustion if needed. Confirm the original hostname still serves the application. Free includes $5 of resource use per billing cycle and may sleep or stop when exhausted. WebSocket activity can keep a service awake.
3. Check [Neon plan allowances](https://neon.com/docs/introduction/plans) for compute, storage and transfer. An available web server still needs a reachable database. Recheck `/api/ready`, login and one replay update after any hosting transition.
4. If Railway is unsuitable, evaluate the existing Render Blueprint with Neon. [Render Free](https://render.com/docs/free) provides 750 instance hours shared by a workspace per calendar month. January has 744 hours. One service fits that time budget if other services do not consume it. Idle services can take about a minute to wake, and build and bandwidth limits also apply. This option changes the URL. Verify it in a fresh browser and ensure the portal accepts the replacement before relying on it. No alternate host is active as part of this check.

### Render Free preflight

The existing [Blueprint](render.yaml) passed structural validation against [Render's published schema](https://render.com/schema/render.yaml.json) with format annotations disabled. These findings are based on configuration, provider documentation and a local smoke check. No requests were made from a Render instance.

| Area | Compatibility and limits |
| --- | --- |
| Runtime and build | Use a **Web Service** from the repository root. [Node 24](https://render.com/docs/node-version) runs [Express](https://render.com/docs/deploy-node-express-app) and serves the compiled Vite bundle. The existing build runs isolated tests. Automatic deploys are off. Verify the selected commit manually. |
| Environment | The Blueprint sets Node 24, production mode and one trusted proxy hop. Verify the actual proxy path. Render supplies PORT and the app defaults to binding 0.0.0.0. Do not copy the local HOST or PORT defaults. DATABASE_URL is a private prompt. JWT_SECRET is generated for the new service. Existing logins must sign in again on a different origin. |
| Data and readiness | Keep the existing pooled Neon database. Render supports outbound [WebSockets](https://render.com/docs/websocket) used by the [Neon driver](https://neon.com/docs/serverless/serverless-driver). Confirm any network allowlist. No database creation, migration, seed or role change is needed. A Node 24 loopback check on port 10000 returned 200 for the SPA, health, manifest and worker. Readiness reached Neon in 3.43 seconds. The match remained READY with no score. |
| Scoring, reports, chat and assistant | One process serves HTTP and WSS on one port. The client follows the current hostname for both socket paths. Replay, manual scoring, chat, quizzes, predictions and reports use PostgreSQL. Local stats, commentary, moderation and highlights need no external AI provider. Confirm replay, reconnect and Fan access after any approved deployment. Avoid running two independent scoring origins without shared event relay. |
| PWA, voice and external services | Managed TLS supports HTTPS and WSS. A different origin requires new offline caches, login, permissions and push subscriptions. A restart clears in-memory push registrations. Gemini, VAPID and Redis are optional and absent from the Blueprint. Do not assume live delivery or provider access. |
| Cold starts and quotas | Free web services sleep after 15 idle minutes. A wake can take about one minute. [HTTP health checks](https://render.com/docs/health-checks) require a 2xx or 3xx response within five seconds. Test a genuine cold visit as well as a warm visit. Repeated readiness queries can keep the database awake while the service runs. If using Neon Free, 744 hours at a constant 0.25 CU would consume 186 CU-hours, above the 100 CU-hour allowance. Allow idle suspension and check actual compute usage. |

**Decision before submission** — With owner approval, verify one Render Free instance against the existing database while leaving Railway available. Confirm that the workspace has spare instance hours, bandwidth and build minutes and that overage charges cannot occur. Only use the Render URL after it passes the cold-start, login, WSS, scorecard, question and readiness checks. If the submitted hostname must stay on Railway, verify the in-place Free plan transition and allowance before the trial expires. Neither free tier guarantees uninterrupted uptime.

## 2. Environment Variables

### Required
- `NODE_ENV=production`
- `DATABASE_URL` — Pooled PostgreSQL URL from Neon (never expose to frontend / `VITE_*`).
- `JWT_SECRET` — Random 32+ character signing secret.
- `TRUST_PROXY_HOPS=1` — Required behind a single Railway or Render reverse proxy so `express-rate-limit` uses client IPs without `X-Forwarded-For` validation errors. Set `0` only for direct local testing.
- `PORT` — Automatically assigned by Railway/Render (defaults to `5000` locally; server binds `0.0.0.0`).

### Optional (Application runs cleanly without these)
- `VAPID_SUBJECT` (`mailto:...`), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` — Enables Web Push wicket notifications (`npx web-push generate-vapid-keys --prefix backend`).
- `REDIS_URL` — Enables `backend/relay.js` Pub/Sub fan-out across multiple backend instances.
- `GEMINI_API_KEY` and optional `GEMINI_MODEL` (default `gemini-2.5-flash`) — Enables server-side `/ask` fallback for unclassified cricket questions.

## 3. Neon Database Migration & Backup Verification

1. Before database operations, check Neon Console backups / Point-in-Time Restore (branch restore) on your Neon project (`silent-tree-89738070` / branch `br-super-sky-bsgw4yxg`).
2. All 7 Prisma migrations (through `20261227120000_fan_predictions`, which creates `"Prediction"` and its two indexes) are already applied on `neondb` (`silent-tree-89738070`).
3. Verify schema readiness (or apply migrations on a brand-new database) from the repository root:
   ```sh
   npm run db:status --prefix backend
   npm run db:check --prefix backend
   ```
   Run `npm run db:deploy --prefix backend` only when setting up an unmigrated database or deploying a new reviewed migration.

## 4. Deployment & Post-Deploy Verification Steps

1. Ensure local fixes are committed and pushed to `KSiraswa/krikbuzz-live` on `main`.
2. Connect the GitHub repository (`main` branch, root directory `/`) in Railway or Render (`railway.json` / `render.yaml` already configure `npm run release`, `node backend/production-server.js`, and `/api/ready`).
3. Configure the required environment variables (`NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `TRUST_PROXY_HOPS`). Optionally add `GEMINI_API_KEY` for fallback Q&A or `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` for Web Push wicket alerts. Deploy as a single backend instance initially; leave `REDIS_URL` unset unless provisioning a real Redis service (real multi-instance Redis remains unverified locally without a live Redis server).
4. Trigger deploy and wait for `/api/ready` to return `200 {"status":"ready"}`.
5. Production already has a verified Admin. Skip promotion on this deployment. For a fresh installation with zero Admins, register an account and run the following in a trusted root terminal connected to the intended database.
   ```sh
   npm.cmd run admin:first --prefix backend
   ```
   In PowerShell, enter the registered address and type `GRANT` exactly. Refresh Account and check for the Admin dashboard. Blank input or a different confirmation cancels. If Prisma reports P2028, check `db:check` and retry. The CLI has separate 15 second transaction acquisition and execution limits. Never pass credentials on the command line.
6. The approved [production fixture](https://krikbuzz-live-production-55d0c841.up.railway.app/matches/790c4be3-dca4-4366-b75b-4b429cb92e6e/live) is ready. Both playing XIs and the opening innings are saved. Use `node scripts/local-demo.js` for rehearsal. The following seed command is for a fresh authorized setup.
   ```sh
   npm run seed:demo --prefix backend
   ```
7. Verify over the live public `https://` URL (`https://krikbuzz-live-production-55d0c841.up.railway.app`):
   - [Health](https://krikbuzz-live-production-55d0c841.up.railway.app/api/health) and [readiness](https://krikbuzz-live-production-55d0c841.up.railway.app/api/ready) must return 200. Compare `X-Release` on readiness with `git ls-remote origin refs/heads/main`. The app accepts only a full hexadecimal [Railway Git commit SHA](https://docs.railway.com/variables/reference). An unchanged JS bundle alone cannot identify the release.
   - Signup/login, `/admin` access (Admin) vs denied (Fan).
   - `/matches/demo/live` shows **Connected** (`wss://`), advances every 2s, replays on reconnect.
   - Live Fan Predictions, Scoring Quiz, Leaderboard, and moderated Fan Chat.
   - Scorecard, Commentary filters, Ask AI, Voice Ask (Chrome/Edge over HTTPS), and Offline Scorecard reload.

## Hosting capacity and test scope

The repository specifies the readiness timeout but no CPU or memory quota. Check [Railway usage and replica limits](https://docs.railway.com/pricing/cost-control) in the service dashboard before capacity planning. A short demo run does not establish sustained capacity. No settings or spending limits were changed.

The hosted script creates one persistent QA Fan and revokes its session in cleanup. It measures 50 sockets across ten scheduled deliveries with one reconnect. Further hosted runs require separate approval. See [measured results](AUDIT_REPORT.md).
