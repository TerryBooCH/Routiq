-- Additive: per-trip to-dos / lists / currency, and per-user preferences.
ALTER TABLE "TripPlan" ADD COLUMN "extras" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "User" ADD COLUMN "prefs" JSONB NOT NULL DEFAULT '{}';
