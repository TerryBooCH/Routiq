-- Additive: places kept / skipped on the Discover page, and the videos they were found in.
CREATE TABLE "DiscoverPick" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "cityKey" TEXT NOT NULL,
  "city" JSONB NOT NULL,
  "placeKey" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'none',
  "name" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "data" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DiscoverPick_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DiscoverPick_userId_cityKey_category_placeKey_key" ON "DiscoverPick"("userId", "cityKey", "category", "placeKey");
CREATE INDEX "DiscoverPick_userId_updatedAt_idx" ON "DiscoverPick"("userId", "updatedAt");
ALTER TABLE "DiscoverPick" ADD CONSTRAINT "DiscoverPick_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
