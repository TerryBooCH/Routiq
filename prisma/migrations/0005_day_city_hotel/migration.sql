-- Per-day "where I am / where I sleep tonight" for the two-column trip table.
ALTER TABLE "TripDay" ADD COLUMN "city" TEXT;
ALTER TABLE "TripDay" ADD COLUMN "hotel" TEXT;
