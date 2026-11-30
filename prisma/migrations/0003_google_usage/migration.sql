CREATE TABLE "GoogleUsage" (
    "day" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "blocked" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "GoogleUsage_pkey" PRIMARY KEY ("day","bucket")
);

CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);
