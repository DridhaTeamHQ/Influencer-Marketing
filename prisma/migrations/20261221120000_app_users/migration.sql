-- CreateTable
CREATE TABLE "AppUser" (
    "id" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL,
    "platform" "DeviceType",
    "phoneVerified" BOOLEAN NOT NULL,
    "referralCode" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppUser_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AppUser_joinedAt_idx" ON "AppUser"("joinedAt");
