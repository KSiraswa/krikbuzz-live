# Krikbuzz Live backend

Use Node.js 24 and run these commands from `backend/`. Set `DATABASE_URL`
in the Git-ignored `.env` file to the pooled PostgreSQL URL from Neon.
Set `JWT_SECRET` in the same file to an independent, randomly generated
secret of at least 32 characters. Never share these values or prefix them
with `VITE_`.

```sh
npm ci
npm run db:generate
npm run db:status
```

Check the target database and review any pending SQL in `prisma/migrations/`
before running `npm run db:deploy`. This applies all pending migrations.
Commit the SQL and migration lock file with schema changes.

Run `npm run db:check` to test connectivity and query the User model without
writing data or printing user records. Start Express with `node server.js`.
The existing `GET /api/health` checks the HTTP server independently.

## Database connections

Import the shared Prisma client with `require("./db")` from the backend root.
It uses the Neon adapter and pooled URL. Supply a password hash when creating
a user. Prisma does not hash passwords automatically.

For migrations, `prisma.config.js` derives the direct Neon hostname in memory.
The `db:status` and `db:deploy` scripts run Prisma Migrate through a temporary
loopback listener and an encrypted WebSocket to Neon. The CLI shows a local
address during these commands. The listener closes when the command finishes.
On networks with PostgreSQL port 5432 available, `npx prisma migrate status`
and `npx prisma migrate deploy` can also connect directly.

## Authentication

Run `npm start` here and `npm run dev` from `frontend/` in a second terminal.
Vite forwards `/api` to Express on port 5000. Serve production traffic over
HTTPS, route `/api` to Express and serve the React entry point for UI routes.
The frontend provides `/login`, `/signup`, `/account` and `/admin`. The original
Vite demo is available at `/starter`.

| Endpoint | Request | Success |
| --- | --- | --- |
| POST /api/auth/signup | JSON with name, email and password | 201 with token and user |
| POST /api/auth/login | JSON with email and password | 200 with token and user |
| GET /api/auth/me | Bearer token | 200 with current user |
| GET /api/auth/admin | Admin Bearer token | 200 with current admin |
| POST /api/auth/logout | Bearer token | 204 and session revoked |

Send the JWT in the `Authorization` header using the `Bearer` scheme.
The browser keeps it in tab-scoped session storage. Tokens last one hour.
Logout revokes only the current session. Use trusted scripts only, as any
script on this origin can read session storage.

Registration trims names, lowercases email addresses and accepts passwords
of at least 8 characters and at most 72 UTF-8 bytes. All signups receive
`FAN`, mapped to the existing PostgreSQL enum value `USER`. Admin access
requires an existing `ADMIN` role set by a trusted operator. Each protected
request checks the database for the current role and active session.

Run `npm test` after generating the Prisma client. Tests apply the checked-in
migrations to a fresh in-memory PostgreSQL instance and never load Neon credentials.

## Teams, players and fixtures

Sign in and use the navigation at the top of the match centre. Fans can search
`/teams`, follow a squad link to `/players`, and filter `/matches` by team
or status. Admins can create and edit records on these same pages.

### First Admin

1. Register your own account and confirm you can log in. Registration does
   not verify email ownership, so use only an account you created and control.
2. From a trusted terminal in `backend/`, run `npm run admin:first`. Ensure
   the configured database is the one you intend to manage.
3. Enter your registered email and type `GRANT` to confirm. Refresh the page.

This command only works while the database has no Admin. It cannot create
accounts or assign additional Admins. Public registration always grants Fan.

### Cricket API

Use the same Bearer token as for the account endpoints. All three collections
support GET, GET by ID, Admin POST, and Admin PATCH by ID.

| Collection | Fields for creating records |
| --- | --- |
| `/api/teams` | `name`, `city`, `code` (2–6 letters or digits) |
| `/api/players` | `name`, `teamId`, `role`, optional `jerseyNumber` (0–999) |
| `/api/matches` | `homeTeamId`, `awayTeamId`, `format`, `venue`, `startsAt` (ISO 8601 with time zone) |

Player roles are `BATTER`, `BOWLER`, `ALL_ROUNDER`, and `WICKET_KEEPER`.
Formats are `T10`, `T20`, `ODI`, and `TEST`. A team cannot occupy two
fixtures at the same start time. No match duration is assumed.
Use `?teamId=<uuid>` on players or matches to filter by team.

Edit a player to transfer them. Toggle **Archived** to retire or restore a
player or team. Admins can find archived entries using the visibility filter
or `?includeArchived=true`. Move or archive active players and cancel upcoming
matches before archiving a team. Toggle **Cancelled** on a fixture to cancel
or reinstate it. These actions retain the records.

## Match preparation

Open `/admin` with an Admin account. The dashboard links to the team, player
and fixture directories and filters fixtures by preparation stage. Use
**Open setup** on an active fixture to visit `/admin/matches/:matchId`.

1. Select exactly 11 active players from each participating team. Use
   **Manage squad** if a side has fewer than 11 available.
2. Record which team won the toss and chose to bat or bowl.
3. Select two different opening batters and a bowler from the opposing XI.
   The server determines the batting and bowling teams and over limit.
4. **Ready to score** confirms first-innings preparation. Live scoring and
   transitions to subsequent innings are separate work.

The match list and `GET /api/matches/:id/setup` return the current
`match.setup` to authenticated users. Fans can expand **Playing XIs** on
the matches page. Setup stages are `SCHEDULED`, `LINEUPS`, `TOSS`, `READY`,
`REVIEW` and `CANCELLED`.

Admin clients save a complete revision with `PUT /api/matches/:id/setup`.

| Field | Value |
| --- | --- |
| `version` | Current setup version from the server, initially zero |
| `homeXI`, `awayXI` | Arrays of 11 distinct player IDs for the respective teams |
| `toss` | Optional object containing `winnerId` and `decision` of `BAT` or `BOWL` |
| `opening` | Optional object containing `strikerId`, `nonStrikerId` and `bowlerId`. Requires the toss |

Omitting the toss or opening reopens the corresponding step. Each save
creates a new revision and retains the preceding one. A stale version
returns HTTP 409. Reload before retrying. Changing the participants or
format starts a fresh setup. Rescheduling keeps the saved selections.
Transferred or archived players are excluded from the current XI and the
fixture needs review. Cancelled fixtures cannot be prepared.

## Live scoring

Admins open **Scoring** from `/admin` or **Open scoring** on a ready
fixture. **Start match** freezes the fixture, lineup and opening players.
Fans can choose **Follow match** from `/matches` before the start, or
**Live score** once play begins. Both use `/matches/:matchId/live`.

Use the number buttons for runs off the bat. **Extras** and **Wicket**
open delivery details. Enter only additional runs for wides and no-balls.
The server adds the automatic penalty. For a run out, select the dismissed
player, completed runs and whether the batters crossed on an unfinished run.
The scorer selects the replacement batter and the next bowler when prompted.
After an innings break, select both openers and the new bowler.

The server tracks six legal deliveries per over, strike rotation, free hits
in limited-overs matches, bowling limits, extras, targets and results.
T10, T20 and ODI use their full scheduled lengths. Tests support declarations,
four innings, an optional five-day follow-on at a 200-run lead and a manual
draw. A tie stands as a tie. Rain adjustments, super overs, substitutions
and unusual dismissal or penalty rules are outside this scoring model.

### Score API and recovery

Read `GET /api/matches/:id/score` with a Bearer token. A new fixture has
version zero and null state. Admins post JSON to the same path with the
current integer `version`, a `type`, and the action fields below.

| Action | Fields |
| --- | --- |
| START | Current `setupVersion` |
| BALL | `runs` from 0 to 6, optional `extra`, `wicket`, `dismissedId` and `crossed` |
| BATTER or BOWLER | `playerId` from the appropriate XI |
| NEXT_INNINGS | `strikerId`, `nonStrikerId`, `bowlerId` and optional `followOn` |
| DECLARE, DRAW, ABANDON or UNDO | No extra fields |

Each accepted action appends an event and score snapshot atomically.
On HTTP 409, reload the score before trying again. Undo restores the
snapshot from before the last delivery or manual ending, including
reversing later replacement selections. It retains the original events.
Starting the next innings closes the previous innings to undo.

Forward WebSocket upgrades at `/api/live` to the same Express server.
Use HTTPS and WSS in production. Send the token and match ID as `token`
and `matchId` in the first JSON frame. A subscription receives
`SUBSCRIBED` and then `SCORE` notices with the committed version.
The client reloads authoritative state over the authenticated score API.
It reconnects after interruptions, polls every six seconds while disconnected
and reconciles every 30 seconds while connected. Immediate notifications
are local to one server process. Multiple instances need a shared event
channel for immediate cross-instance updates.

## Fan match centre

The homepage at `/` offers login and registration to guests. After either
action, the same URL opens the match centre. It highlights live games first,
then scheduled games and the latest result. Starred teams take priority
within live and scheduled games. The browser saves favourite team IDs in
local storage per account. These preferences stay on that browser.

Search by team, code or venue and filter by format, status or **My teams**.
Open `/history` for finished and cancelled matches. Times use the browser's
time zone. Both pages use the authenticated `GET /api/match-centre` feed.
Send `"all"` as the WebSocket `matchId` to receive score revision notices
for all fixtures. Changes to schedules appear on the next feed refresh.

Open `/matches/:matchId/scorecard` or `/matches/:matchId/commentary` for
per-innings reports. Both read `GET /api/matches/:id/report` with a Bearer
token. The response contains a score version and state, with batting and
bowling order, dismissals, fall of wickets and newest-first deliveries for
each innings. The state is null before play begins. Reports follow the
current revision after scorer corrections and leave the event log intact.

Commentary describes recorded events using fixed rules. Wides and no-balls
share the next legal delivery's number. Fielder names are unavailable in
the scoring data. Filter by wickets, boundaries or extras and select
**Earlier deliveries** to read more than the latest 24 matching balls.
