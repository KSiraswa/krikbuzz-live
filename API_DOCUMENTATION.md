# Krikbuzz Live — API & WebSocket Documentation

All `/api/*` responses include `Cache-Control: no-store`. Unless noted as public, endpoints require `Authorization: Bearer <token>`.

## 1. Health & Authentication

| Method & Path | Auth | Request Body / Query | Responses |
| --- | --- | --- | --- |
| `GET /api/health` | Public | — | `200 {"status":"ok"}` |
| `GET /api/ready` | Public | — | `200 {"status":"ready"}` or `503 {"status":"unavailable"}` (cached 5s) |
| `POST /api/auth/signup` | Public | `{"name","email","password"}` (password 8 chars–72 UTF-8 bytes; always assigns `FAN`) | `201 {"token","user"}`, `400`, `409`, `429` |
| `POST /api/auth/login` | Public | `{"email","password"}` | `200 {"token","user"}`, `401`, `429` |
| `GET /api/auth/me` | Fan/Admin | — | `200 {"user"}`, `401` |
| `GET /api/auth/admin` | Admin | — | `200 {"user"}`, `401`, `403` |
| `POST /api/auth/logout` | Fan/Admin | — | `204` (revokes current session + closes active WS/alerts) |

## 2. Teams, Players, Fixtures & Match Setup

| Method & Path | Auth | Details |
| --- | --- | --- |
| `GET /api/teams`, `GET /api/teams/:id` | Fan/Admin | Lists active teams (`?includeArchived=true` for Admin). |
| `POST /api/teams`, `PATCH /api/teams/:id` | Admin | Create/edit team (`name`, `city`, `code` 2–6 alphanumeric, `archived`). |
| `GET /api/players`, `GET /api/players/:id` | Fan/Admin | Supports `?teamId=<uuid>` and Admin `?includeArchived=true`. |
| `POST /api/players`, `PATCH /api/players/:id` | Admin | Create/transfer/archive player (`name`, `teamId`, `role`, optional `jerseyNumber`). |
| `GET /api/matches`, `GET /api/matches/:id` | Fan/Admin | Unfiltered `GET /api/matches` includes the always-live `demo` fixture (`status: "LIVE"`). |
| `POST /api/matches`, `PATCH /api/matches/:id` | Admin | Schedule/reschedule/cancel fixture (`homeTeamId`, `awayTeamId`, `format`, `venue`, `startsAt` ISO 8601 with TZ). |
| `GET /api/matches/:id/setup` | Fan/Admin | Returns current `match.setup` stage (`SCHEDULED`, `LINEUPS`, `TOSS`, `READY`, `REVIEW`, `CANCELLED`). |
| `PUT /api/matches/:id/setup` | Admin | Optimistic versioned save (`version`, `homeXI[11]`, `awayXI[11]`, optional `toss`, optional `opening`). Returns `409` on stale version. |
| `GET /api/match-centre` | Fan/Admin | Lightweight live/scheduled/result feed across fixtures plus `demo`. |

## 3. Scoring, Reports & Demo Playback

`:id` accepts a match UUID or `demo` on read/room endpoints below.

| Method & Path | Auth | Details |
| --- | --- | --- |
| `GET /api/matches/:id/score` | Fan/Admin | Returns `{"version","state"}`. |
| `POST /api/matches/:id/score` | Admin | Manual fixtures only. Requires `version` and `type` (`START`, `BALL`, `BATTER`, `BOWLER`, `NEXT_INNINGS`, `DECLARE`, `DRAW`, `ABANDON`, `UNDO`). Returns `201 {"version","state"}` or `409`. |
| `GET /api/matches/:id/report` | Fan/Admin | Returns `{"version","state"}` with `battingOrder`, `bowlingOrder`, `falls`, and newest-first `deliveries` with commentary. |
| `GET /api/matches/:id/balls?since=0` | Fan/Admin | Exclusive integer cursor (`0..2147483647`). Returns `{"balls","latest","hasMore"}` (up to 500 per page). |
| `POST /api/matches/demo/simulate` | Admin | Advances `demo` recording by one delivery (`{}`). Returns `200 {"ball"}`. Non-demo fixtures return `400`. |

## 4. Fan Chat, Live Predictions, Quiz, Ask AI & Alerts

| Method & Path | Auth | Request / Response |
| --- | --- | --- |
| `GET /api/matches/:id/chat` | Fan/Admin | Returns latest 50 messages (`oldest` first): `{"messages":[{id,text,createdAt,user:{name}}]}`. |
| `POST /api/matches/:id/chat` | Fan/Admin | Body: `{"text"}` (1–280 chars). Returns `201 {"message"}`. Rejects abuse (`422`) and `>5` messages in 10s per user (`429`). |
| `GET /api/matches/:id/leaderboard` | Fan/Admin | Auto-settles pending predictions if outcomes are decided; returns `{"leaderboard","quiz","challenge"}` (`quiz.canEnter` & `challenge.canEnter` are `true` only for `FAN`). |
| `POST /api/matches/:id/predictions` | **Fan only** | **Live prediction:** `{"target","pick"}` (e.g. `MATCH_WINNER` / `WINNER:<cycle>` with `HOME`/`AWAY`, or `OVER:1:2` with `0-5`/`6-10`/`11+`). Returns `201 {"prediction"}`; partial/uncompleted overs settle as `VOID` (0 pts).<br>**Scoring quiz:** `{"round","answer"}`. Returns `201 {"entry"}`.<br>Returns `403` for Admin, `400` for extra/invalid fields (`points`), `409` for duplicate or locked/closed rounds. |
| `POST /api/matches/:id/ask` | Fan/Admin | Body: `{"question","innings"?}`. Returns `200 {"answer","innings","version","status","source"}`. Evaluates local TF-IDF + deterministic stats first (`source:"local"`), then optional `GEMINI_API_KEY` fallback (`source:"gemini"`) or structured `unsupported` / `gemini_unavailable` states (`source:"none"`). |
| `GET /api/matches/:id/alerts` | Fan/Admin | Returns `{"publicKey","active"}` (`publicKey` is `null` if VAPID is unconfigured). |
| `POST /api/matches/:id/alerts` | Fan/Admin | Body: `{"subscription"}` or `{"enabled":false}`. Validates HTTPS push host (Chrome/Firefox/Safari/Edge) & keys. Returns `200 {"publicKey","active"}` or `503` if unconfigured. |

## 5. WebSocket Protocol

- **Ball & Chat Stream:** `GET /ws?matchId=<id|demo>&since=<int>`
- **Revision Feed:** `GET /api/live` (supports `matchId` of UUID, `demo`, or `"all"`)
- **Authentication:** Send `Authorization: Bearer <token>` header on upgrade, or send JSON `{"token":"<jwt>","matchId":"..."}` as the first frame within 15 seconds (tokens are never placed in URL query strings).
- **Ordering & Replay:** On `/ws`, missed balls with `seq > since` replay in ascending sequence order before `{"type":"SUBSCRIBED","matchId","seq"}` is emitted, followed by live `{"type":"ball",...}`, `{"type":"chat",...}`, and `{"type":"SCORE",...}` events.
- **Revocation / Relay Drop:** Session logout/expiry closes sockets with `1008`; Redis relay drop closes sockets with `1012` so clients reconnect with `since` and replay deterministically from PostgreSQL.
