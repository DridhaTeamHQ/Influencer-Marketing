import type { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { routes } from "@/lib/routes";
import { connectedStores, getSyncStatus, runSync } from "@/lib/stores/sync";

export const maxDuration = 180;

/**
 * GET /api/cron/stores — copies new Google Play and App Store reports every day, so installs on the
 * Ads, Influencers and App Stores pages stay current even when nobody opens the App Stores page.
 * Vercel Cron calls it (see vercel.json) with `Authorization: Bearer <CRON_SECRET>`.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not configured on the server" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });

  // Google Play signs in with Vercel's OIDC token, which Vercel sends with the request.
  const oidcToken = request.headers.get("x-vercel-oidc-token");
  const stores = connectedStores();
  await Promise.all(stores.map((store) => runSync(store, oidcToken)));
  const results = await Promise.all(stores.map(async (store) => ({ store, ...(await getSyncStatus(store)) })));

  await invalidate("stores", "links");
  revalidatePath(routes.stores);
  revalidatePath(routes.ads);
  return Response.json(results, { status: results.some((r) => r.error) ? 500 : 200 });
}
