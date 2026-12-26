BEGIN;

CREATE TYPE "PlayerRole" AS ENUM ('BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER');
CREATE TYPE "MatchFormat" AS ENUM ('T10', 'T20', 'ODI', 'TEST');

CREATE TABLE "Team" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "name" VARCHAR(80) NOT NULL,
    "code" VARCHAR(6) NOT NULL CHECK ("code" ~ '^[A-Z0-9]{2,6}$'),
    "city" VARCHAR(80) NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX "Team_code_key" ON "Team"("code");
CREATE UNIQUE INDEX "Team_name_lower_key" ON "Team"(lower("name"));

CREATE TABLE "Player" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "name" VARCHAR(80) NOT NULL,
    "role" "PlayerRole" NOT NULL,
    "jerseyNumber" INTEGER CHECK ("jerseyNumber" BETWEEN 0 AND 999),
    "teamId" UUID NOT NULL REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "archived" BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX "Player_teamId_archived_idx" ON "Player"("teamId", "archived");
CREATE UNIQUE INDEX "Player_active_jersey_key" ON "Player"("teamId", "jerseyNumber")
    WHERE NOT "archived";

CREATE TABLE "Match" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "homeTeamId" UUID NOT NULL REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "awayTeamId" UUID NOT NULL REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "format" "MatchFormat" NOT NULL,
    "venue" VARCHAR(120) NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Match_distinct_teams" CHECK ("homeTeamId" <> "awayTeamId")
);
CREATE INDEX "Match_startsAt_idx" ON "Match"("startsAt");
CREATE INDEX "Match_homeTeamId_startsAt_idx" ON "Match"("homeTeamId", "startsAt");
CREATE INDEX "Match_awayTeamId_startsAt_idx" ON "Match"("awayTeamId", "startsAt");

COMMIT;
