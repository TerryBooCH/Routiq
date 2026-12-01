-- Read-only share links
ALTER TABLE "TripPlan" ADD COLUMN "shareToken" TEXT;
CREATE UNIQUE INDEX "TripPlan_shareToken_key" ON "TripPlan"("shareToken");
