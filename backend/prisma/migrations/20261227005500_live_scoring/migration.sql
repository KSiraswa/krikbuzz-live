BEGIN;

CREATE TYPE "ScoreStatus" AS ENUM ('LIVE', 'BREAK', 'FINISHED');

CREATE TABLE "ScoreEvent" (
    "matchId" UUID NOT NULL REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "version" INTEGER NOT NULL CHECK ("version" > 0),
    "setupId" UUID NOT NULL REFERENCES "MatchSetup"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "status" "ScoreStatus" NOT NULL,
    "action" JSONB NOT NULL,
    "state" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("matchId", "version")
);

COMMIT;
