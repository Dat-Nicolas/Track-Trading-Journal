-- Phase 2A: Additive public read-only columns for Paper Demo track record
ALTER TABLE "TradingAccount"
  ADD COLUMN "isPublicReadOnly" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "publicSlug" TEXT;

CREATE UNIQUE INDEX "TradingAccount_publicSlug_key" ON "TradingAccount"("publicSlug");
