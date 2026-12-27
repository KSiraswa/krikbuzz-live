BEGIN;
CREATE TABLE "DemoStream" (
    "id" TEXT PRIMARY KEY,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actions" JSONB NOT NULL,
    "advances" INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE "ChatMessage" (
    "id" SERIAL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "text" VARCHAR(280) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ChatMessage_matchId_id_idx" ON "ChatMessage" ("matchId","id");
CREATE INDEX "ChatMessage_userId_createdAt_idx" ON "ChatMessage" ("userId","createdAt");
CREATE TABLE "QuizEntry" (
    "matchId" TEXT NOT NULL,
    "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "round" INTEGER NOT NULL,
    "answer" INTEGER NOT NULL,
    "correct" BOOLEAN NOT NULL,
    PRIMARY KEY ("matchId","userId","round")
);
COMMIT;
