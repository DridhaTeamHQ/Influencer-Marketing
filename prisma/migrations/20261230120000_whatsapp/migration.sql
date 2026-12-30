-- CreateEnum
CREATE TYPE "ScheduleFrequency" AS ENUM ('DAILY', 'WEEKLY');

-- CreateTable
CREATE TABLE "WhatsappAuth" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "creds" TEXT NOT NULL,
    "phoneNumber" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappAuth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsappKey" (
    "type" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "WhatsappKey_pkey" PRIMARY KEY ("type","id")
);

-- CreateTable
CREATE TABLE "WhatsappRecipient" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "label" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsappRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsappSchedule" (
    "id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "frequency" "ScheduleFrequency" NOT NULL,
    "hour" INTEGER NOT NULL,
    "weekday" INTEGER,
    "lastSentOn" TEXT,
    "lastResult" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsappSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappRecipient_number_key" ON "WhatsappRecipient"("number");


-- Supabase can serve public tables through its Data API. Only the app's own (owner) connection,
-- which row level security doesn't restrict, should reach these.
ALTER TABLE "WhatsappAuth" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WhatsappKey" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WhatsappRecipient" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WhatsappSchedule" ENABLE ROW LEVEL SECURITY;
