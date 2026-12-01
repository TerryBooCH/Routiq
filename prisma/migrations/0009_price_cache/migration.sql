-- Additive: remembered price lookups (shared cache).
CREATE TABLE "PriceCache" (
  "key" TEXT NOT NULL,
  "found" BOOLEAN NOT NULL,
  "data" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PriceCache_pkey" PRIMARY KEY ("key")
);
