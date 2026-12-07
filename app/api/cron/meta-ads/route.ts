import { revalidatePath } from "next/cache";
import { syncMetaAds } from "@/lib/ads/meta-ads-sync";
import { routes } from "@/lib/routes";
import { invalidate } from "@/lib/cache";

export const maxDuration = 180;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not configured on the server" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await syncMetaAds("daily");
  if (result.status !== "skipped") {
    await invalidate("ads");
    revalidatePath(routes.ads);
  }
  return Response.json(result, { status: result.status === "failed" ? 502 : 200 });
}
