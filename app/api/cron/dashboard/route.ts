import { dailyComparison } from "@/lib/dashboard/growth";
import { dashboardDay } from "@/lib/dashboard/report-day";
import { expireDashboardReports } from "@/lib/dashboard/snapshot";

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const today = dashboardDay();
  await dailyComparison(today);
  await expireDashboardReports(today);
  return Response.json({ day: today });
}
