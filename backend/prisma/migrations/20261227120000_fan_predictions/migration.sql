BEGIN;
CREATE TABLE "Prediction" (
    "id" SERIAL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "target" TEXT NOT NULL,
    "pick" TEXT NOT NULL,
    "points" INTEGER,
    "correct" BOOLEAN,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMPTZ(3)
);
CREATE UNIQUE INDEX "Prediction_matchId_userId_target_key" ON "Prediction"("matchId", "userId", "target");
CREATE INDEX "Prediction_matchId_target_idx" ON "Prediction"("matchId", "target");
COMMIT;
