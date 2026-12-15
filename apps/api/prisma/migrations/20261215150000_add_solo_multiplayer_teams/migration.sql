-- CreateEnum
CREATE TYPE "SoloMode" AS ENUM ('FFA', 'TEAM');

-- DropIndex (allow multiple GUEST participants in 1vN and Team rooms)
DROP INDEX IF EXISTS "SoloParticipant_challengeId_role_key";

-- AlterTable
ALTER TABLE "SoloChallenge"
  ADD COLUMN "mode" "SoloMode" NOT NULL DEFAULT 'FFA',
  ADD COLUMN "maxPlayers" INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN "teamSize" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "winnerTeam" INTEGER;

-- AlterTable
ALTER TABLE "SoloParticipant"
  ADD COLUMN "team" INTEGER;

-- CreateIndex
CREATE INDEX "SoloParticipant_challengeId_idx" ON "SoloParticipant"("challengeId");
