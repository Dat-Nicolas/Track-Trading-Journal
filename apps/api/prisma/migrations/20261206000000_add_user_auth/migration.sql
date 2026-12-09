-- AlterTable: add passwordHash and per-user webhookKey for real multi-user authentication
ALTER TABLE "User" ADD COLUMN "passwordHash" TEXT;
ALTER TABLE "User" ADD COLUMN "webhookKey" TEXT;

-- Backfill existing users with deterministic-unique webhook keys before enforcing NOT NULL + UNIQUE
UPDATE "User"
SET "webhookKey" = 'whk_' || md5("id" || '-' || clock_timestamp()::text || '-' || random()::text)
WHERE "webhookKey" IS NULL;

ALTER TABLE "User" ALTER COLUMN "webhookKey" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "User_webhookKey_key" ON "User"("webhookKey");
