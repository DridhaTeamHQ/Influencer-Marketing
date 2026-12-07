"use server";

import { revalidatePath } from "next/cache";
import { syncMetaAds } from "@/lib/ads/meta-ads-sync";
import { routes } from "@/lib/routes";
import { requireSection } from "@/lib/session";
import { invalidate } from "@/lib/cache";

export async function fetchMetaAdsNow() {
  await requireSection("ads");
  try {
    const result = await syncMetaAds("manual");
    await invalidate("ads");
    revalidatePath(routes.ads);
    if (result.status === "saved") return { ok: true as const };
    if (result.status === "partial") return { ok: true as const, warning: result.message };
    return { ok: false as const, error: result.message };
  } catch {
    return { ok: false as const, error: "The Meta Ads sync couldn’t finish. Previously saved data was kept." };
  }
}
