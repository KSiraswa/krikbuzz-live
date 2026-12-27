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

1. Before applying migrations, check Neon Console backups / Point-in-Time Restore (branch restore) on your Neon project (`silent-tree-89738070` / branch `br-super-sky-bsgw4yxg`).
2. Review the additive migration SQL (`backend/prisma/migrations/20261227120000_fan_predictions/migration.sql`). It only creates `"Prediction"` and its two indexes.
3. Apply pending migrations from `backend/` (requires explicit deployment approval on production DB):
   ```sh
   npm run db:deploy --prefix backend
   npm run db:status --prefix backend
   npm run db:check --prefix backend
   ```
   Confirm all 7 migrations are applied and `db:status` reports up to date.

## 4. Deployment & Post-Deploy Verification Steps

1. Ensure local fixes are committed and pushed to `KSiraswa/krikbuzz-live` on `main`.
2. Connect the GitHub repository (`main` branch, root directory `/`) in Railway or Render.
3. Configure the required (and any optional) environment variables above.
4. Trigger deploy and wait for `/api/ready` to return `200 {"status":"ready"}`.
5. Register your initial account in the deployed UI, then promote the first Admin from a trusted local terminal pointing at the Neon `DATABASE_URL` (only works while 0 Admins exist):
   ```sh
   npm run admin:first --prefix backend
   ```
6. Verify over the live public `https://` URL:
   - `GET /api/health` (`200`) and `GET /api/ready` (`200`).
   - Signup/login, `/admin` access (Admin) vs denied (Fan).
   - `/matches/demo/live` shows **Connected** (`wss://`), advances every 2s, replays on reconnect.
   - Live Fan Predictions, Scoring Quiz, Leaderboard, and moderated Fan Chat.
   - Scorecard, Commentary filters, Ask AI, Voice Ask (Chrome/Edge over HTTPS), and Offline Scorecard reload.
