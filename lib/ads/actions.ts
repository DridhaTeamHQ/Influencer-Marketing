"use server";

import { revalidatePath } from "next/cache";
import { syncMetaAds } from "@/lib/ads/meta-ads-sync";
import { routes } from "@/lib/routes";
import { requireSection } from "@/lib/session";
import { invalidate } from "@/lib/cache";
import { GOOGLE_ADS_PLATFORM, requestManualFetch } from "@/lib/social/snapshots";
import { errorMessage } from "@/lib/stores/shared";

type FetchResult = { ok: true; warning?: string } | { ok: false; error: string };

async function metaNow(): Promise<FetchResult> {
  try {
    const result = await syncMetaAds("manual");
    if (result.status === "saved") return { ok: true };
    if (result.status === "partial") return { ok: true, warning: result.message };
    return { ok: false, error: result.message };
  } catch {
    return { ok: false, error: "The Meta Ads sync couldn’t finish. Previously saved data was kept." };
  }
}

/** Counts the press; every saved Google copy is then older than it, so the page reads Google again. */
async function googleNow(): Promise<FetchResult> {
  try {
    return await requestManualFetch(GOOGLE_ADS_PLATFORM);
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

async function done<T>(result: T) {
  await invalidate("ads");
  revalidatePath(routes.ads);
  return result;
}

export async function fetchMetaAdsNow() {
  await requireSection("ads");
  return done(await metaNow());
}

/** "Fetch now" on every Ads tab: Meta and Google together, one press of each, so both show the same moment. */
export async function fetchAllAdsNow(): Promise<FetchResult> {
  await requireSection("ads");
  const [meta, google] = await Promise.all([metaNow(), googleNow()]);
  const problems = [
    meta.ok ? meta.warning : `Meta Ads: ${meta.error}`,
    google.ok ? google.warning : `Google Ads: ${google.error}`,
  ].filter(Boolean);
  if (!meta.ok && !google.ok) return done({ ok: false as const, error: problems.join(" ") });
  return done(problems.length ? { ok: true as const, warning: problems.join(" ") } : { ok: true as const });
}
