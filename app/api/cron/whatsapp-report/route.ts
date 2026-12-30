import type { NextRequest } from "next/server";
import { sendDueReport } from "@/lib/whatsapp/scheduler";

export const maxDuration = 300;

/**
 * GET /api/cron/whatsapp-report — sends the WhatsApp ads report if one of the schedules is due.
 * Vercel Cron calls it (see vercel.json) with `Authorization: Bearer <CRON_SECRET>`, every hour at :30 UTC:
 * the start of an hour in India. Running more than once a day needs Vercel's Pro plan.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not configured on the server" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const result = await sendDueReport();
  if (!result) return Response.json({ due: false });
  return Response.json(result, { status: result.ok ? 200 : 500 });
}
