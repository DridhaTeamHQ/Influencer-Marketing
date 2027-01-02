import { revalidatePath } from "next/cache";
import { dailyAdsFetch } from "@/lib/ads/daily-fetch";
import { getAdsOverview } from "@/lib/ads/overview";
import { routes } from "@/lib/routes";
import { ADS_RANGE_OPTIONS, parseStoreRange } from "@/lib/stores/range";
import { errorMessage, indiaToday } from "@/lib/stores/shared";

export const maxDuration = 300;

/**
 * GET /api/cron/meta-ads — the day's automatic "Fetch now" for Meta and Google, at 9 AM in India.
 * Vercel Cron calls it (see vercel.json) with `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not configured on the server" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await dailyAdsFetch();
  // Loading the page's own dates now reads Google too, and the first visitor doesn't wait for it.
  const google = await getAdsOverview(parseStoreRange({}, indiaToday(), ADS_RANGE_OPTIONS), (channel) => channel, { savedOnly: true }).then(
    ({ platforms }) => platforms.find((p) => p.key === "google")?.missing ?? "read",
    errorMessage,
  );
  revalidatePath(routes.ads);
  return Response.json({ ...result, google }, { status: result.status === "failed" ? 502 : 200 });
}
