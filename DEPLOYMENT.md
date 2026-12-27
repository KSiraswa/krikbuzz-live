# Krikbuzz Live — Production Deployment Guide

## 1. Platform Comparison (Railway vs. Render)

| Consideration | Railway (`railway.json`) | Render (`render.yaml`) |
| --- | --- | --- |
| **Config File** | [railway.json](railway.json) | [render.yaml](render.yaml) |
| **Build Command** | `npm run release` | `npm run release` |
| **Start Command** | `node backend/production-server.js` | `node backend/production-server.js` |
| **Healthcheck Path** | `/api/ready` (`healthcheckTimeout: 120`) | `/api/ready` |
| **`TRUST_PROXY_HOPS`** | `1` (set in Railway service variables) | `1` (preconfigured in `render.yaml`) |
| **WebSocket / Free Tier** | Supports persistent Node WebSockets while project credits/trial allow. | Free web service (`plan: free`) sleeps after 15 idle minutes. The shared database already has an Admin. |
| **Recommendation** | Current verified URL. Confirm the Free transition and usage before relying on January coverage. | Alternative prepared. Use only after workspace authorization, deployment and hosted checks. |

> Never commit secrets or purchase paid upgrades without explicit project approval. Keep a **single backend instance** initially (`1` replica) unless `REDIS_URL` is configured.

### Availability through 31 January 2027

**27 December 2026** — Railway serves the public app. Its trial alone fails the coverage requirement. The operator reported 30 days and $4.98 remaining, giving an estimated 26 January end date, possibly earlier with usage. No plan has been changed. Render still needs authenticated workspace access. Account balances, future uptime and hostname retention after a plan change are unverified.

| Resource | Published allowance and decision |
| --- | --- |
| [Railway Free](https://docs.railway.com/pricing/free-plan) | Every workspace is eligible without a card. One project, up to three services, 1 vCPU and 0.5 GB RAM each, and $5 of usage per cycle. Idle services can sleep. Exhausting the allowance stops them. The trial ending can stop services until redeployment. |
| [Render Free](https://render.com/docs/free) | January has 744 hours, leaving six shared hours if one service runs continuously out of 750 per calendar month. Hobby includes [5 GB outbound](https://render.com/docs/outbound-bandwidth) and [500 Starter pipeline minutes](https://render.com/docs/build-pipeline) monthly. Check remaining allowances and any overage exposure before deploying. |
| [Neon Free](https://neon.com/docs/introduction/plans) | If the project is on Free, budget 100 CU-hours, 1 GB of storage and 5 GB of public transfer per project per month. A read-only check measured 8.4 MiB for this database. Only the Neon dashboard can confirm total project usage and plan here. Both hosts share the same allowance. |

1. Open [Railway Plans](https://railway.com/workspace/plans) in the owning workspace. Check **Usage**, reset date and [spending limits](https://docs.railway.com/pricing/cost-control). Compare observed daily costs with the balance for each remaining cycle. At $4.98 over 30 days the trial budget averages about $0.166 per day.
2. Before credit or trial expiry, check that **Free** is offered at $0. For a transition, keep the same project, service and generated domain, select Free and redeploy the existing service if required. The plan includes a Railway domain per service. The documentation gives no guarantee for a particular hostname. Check the original [app](https://krikbuzz-live-production-55d0c841.up.railway.app) and [readiness](https://krikbuzz-live-production-55d0c841.up.railway.app/api/ready) after the change. Stop if payment is requested.
3. In Neon, check **Usage** for compute, storage and transfer through the current cycle and January. At 0.25 CU, 100 CU-hours allow 400 active hours. Leave idle suspension enabled and avoid keep-alive jobs. Check actual consumption after adding another host.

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

### Render deployment and acceptance

1. Open [Deploy to Render](https://render.com/deploy?repo=https://github.com/KSiraswa/krikbuzz-live) and sign in to the intended workspace. Check for an existing service first. Select `KSiraswa/krikbuzz-live`, branch `main`, root `render.yaml`. Review the plan before applying. Expect exactly **one Free Node Web Service**, no new database, disk or paid resources. Stop if a card or paid change is required.
2. In Render's private `DATABASE_URL` field, enter only the existing pooled Neon value from `backend/.env`. Leave `JWT_SECRET` generated by Render and the other Blueprint settings intact. Skip migrations, seeding and Admin promotion. Apply the Blueprint and wait for **Live**. Compare the deployed commit in Events with GitHub main. Keep Railway available and copy the actual HTTPS hostname from Render.
3. Open that hostname in incognito. Check the homepage, `/api/health` (200, `ok`) and `/api/ready` (200, `ready`). Register a Fan, sign out, then test the private judge Fan. Confirm the Admin route denies the Fan. The owner should check **Admin → Scoring** privately and leave Emerald vs Crimson **READY**. Do not start it.
4. Use **Kochi Waves vs Jaipur Suns** on the same host. Verify WSS frames in the browser Network panel, a changing score, prediction options, leaderboard, scorecard, commentary filters and **Ask AI → Match summary**. Check at 390 × 844. Log out and close all tabs. After at least 16 idle minutes, confirm spin-down in Render, then time a fresh visit through readiness and a connected replay. Record any wake failures.
5. Keep Railway as the candidate link while it works. Prefer that URL if the Free transition, hostname and usage checks pass. Use the actual Render link only after the above checks pass and quota is sufficient. Keep the scorer and all viewers on one origin. Neither free service guarantees uninterrupted access.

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
