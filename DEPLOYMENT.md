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
| **Recommendation** | **Prefer Railway** if your account has active credits/eligible plan (avoids free-tier cold sleep). | **Fallback to Render** using `render.yaml` if Railway requires billing/upgrade. |

> Never commit secrets or purchase paid upgrades without explicit project approval. Keep a **single backend instance** initially (`1` replica) unless `REDIS_URL` is configured.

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
5. Use your registered email on the deployed UI, then promote the first Admin from a trusted local terminal pointing at the Neon `DATABASE_URL` (only works while 0 Admins exist):
   ```sh
   npm.cmd run admin:first --prefix backend
   ```
   In PowerShell, enter the registered address and type `GRANT` exactly. Refresh Account and check for the Admin dashboard. Blank input or a different confirmation cancels. If Prisma reports P2028, check `db:check` and retry. The CLI has separate 15 second transaction acquisition and execution limits. Never pass credentials on the command line.
6. Production seeding was declined for this release. Use `node scripts/local-demo.js` for rehearsal. Only on a separately approved database, the idempotent seed command is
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
