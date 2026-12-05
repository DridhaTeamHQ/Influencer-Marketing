"use server";

import { revalidatePath } from "next/cache";
import { routes } from "@/lib/routes";
import { requireSection } from "@/lib/session";
import { META_ADS_PLATFORM, requestManualFetch } from "@/lib/social/snapshots";
import { errorMessage } from "@/lib/stores/shared";

/**
 * "Fetch now" on the Meta Ads page: reads from Meta again instead of today's saved copy, at most
 * MANUAL_FETCHES_PER_DAY times a day (counted apart from Instagram and Facebook).
 */
export async function fetchMetaAdsNow() {
  await requireSection("ads");
  try {
    const result = await requestManualFetch(META_ADS_PLATFORM);
    // Re-renders the page, which reads from Meta because the saved copies are now older than this press.
    if (result.ok) revalidatePath(routes.metaAds);
    return result;
  } catch (e) {
    return { ok: false as const, error: errorMessage(e) };
  }
}
