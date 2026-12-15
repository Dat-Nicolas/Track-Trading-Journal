-- Additive only: zero breaking changes to existing 7 tables
ALTER TYPE "TradeSource" ADD VALUE IF NOT EXISTS 'PAPER_WEBHOOK';

ALTER TABLE "TradingAccount" ADD COLUMN IF NOT EXISTS "isSystemDemo" BOOLEAN NOT NULL DEFAULT false;
