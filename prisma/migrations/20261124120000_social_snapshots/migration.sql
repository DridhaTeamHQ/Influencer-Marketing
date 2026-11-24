-- CreateTable
CREATE TABLE "SocialSnapshot" (
    "platform" "SocialPlatform" NOT NULL,
    "key" TEXT NOT NULL,
    "data" JSONB,
    "fetchedAt" TIMESTAMP(3),
    "error" TEXT,
    "failedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialSnapshot_pkey" PRIMARY KEY ("platform","key")
);

-- CreateTable
CREATE TABLE "SocialFetch" (
    "id" TEXT NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialFetch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SocialFetch_platform_createdAt_idx" ON "SocialFetch"("platform", "createdAt");
