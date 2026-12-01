-- Additive: per-user AI settings (provider, models, API keys).
ALTER TABLE "User" ADD COLUMN "ai" JSONB NOT NULL DEFAULT '{}';
