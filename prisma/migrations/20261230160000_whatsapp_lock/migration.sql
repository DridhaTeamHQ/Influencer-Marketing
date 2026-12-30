-- CreateTable
CREATE TABLE "WhatsappLock" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "owner" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappLock_pkey" PRIMARY KEY ("id")
);

-- Not reachable through Supabase's Data API, like the other WhatsApp tables.
ALTER TABLE "WhatsappLock" ENABLE ROW LEVEL SECURITY;
