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
