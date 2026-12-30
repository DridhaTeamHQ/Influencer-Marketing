import { metaAdsAccountId } from "@/lib/ads/meta-ads-api";
import { readMetaAdsSyncState, syncMetaAds } from "@/lib/ads/meta-ads-sync";
import { invalidate } from "@/lib/cache";

/** A sync takes about 10 seconds; one that stopped halfway frees itself after three minutes. */
const PATIENCE = 150_000;

/**
 * The day's automatic "Fetch now" (9 AM in India) for Meta and Google: Google's saved copies count as
 * old after a Meta sync, so they are read again too (lib/ads/google-ads.ts). It does nothing when the
 * day's fetch is already in, and waits for one that is running, so the ads numbers are up to date
 * once this resolves. No "Fetch now" press is used.
 */
export async function dailyAdsFetch() {
  const giveUp = Date.now() + PATIENCE;
  for (let waited = false; ; waited = true) {
    const result = await syncMetaAds("daily");
    if (result.status !== "skipped" || waited) await invalidate("ads");
    if (result.status !== "skipped") return result;
    const { run } = await readMetaAdsSyncState(metaAdsAccountId());
    if (!run || run.expiresAt <= Date.now() || Date.now() > giveUp) return result;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
}
