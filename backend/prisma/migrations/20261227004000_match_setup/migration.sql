BEGIN;

CREATE TYPE "TossDecision" AS ENUM ('BAT', 'BOWL');

CREATE TABLE "MatchSetup" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "matchId" UUID NOT NULL REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "version" INTEGER NOT NULL CHECK ("version" > 0),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tossWinnerId" UUID REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "decision" "TossDecision",
    CHECK (("tossWinnerId" IS NULL) = ("decision" IS NULL))
);
CREATE UNIQUE INDEX "MatchSetup_matchId_version_key" ON "MatchSetup"("matchId", "version");

CREATE TABLE "PlayingMember" (
    "setupId" UUID NOT NULL REFERENCES "MatchSetup"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "playerId" UUID NOT NULL REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "teamId" UUID NOT NULL REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    PRIMARY KEY ("setupId", "playerId")
);

CREATE TABLE "Innings" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "setupId" UUID NOT NULL REFERENCES "MatchSetup"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "number" INTEGER NOT NULL CHECK ("number" BETWEEN 1 AND 4),
    "battingTeamId" UUID NOT NULL REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "bowlingTeamId" UUID NOT NULL REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "overLimit" INTEGER CHECK ("overLimit" > 0),
    "strikerId" UUID NOT NULL REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "nonStrikerId" UUID NOT NULL REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "bowlerId" UUID NOT NULL REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ("battingTeamId" <> "bowlingTeamId"),
    CHECK ("strikerId" <> "nonStrikerId" AND "strikerId" <> "bowlerId" AND "nonStrikerId" <> "bowlerId")
);
CREATE UNIQUE INDEX "Innings_setupId_number_key" ON "Innings"("setupId", "number");

COMMIT;
