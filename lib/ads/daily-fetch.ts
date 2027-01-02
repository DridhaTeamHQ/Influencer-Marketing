import { metaAdsAccountId } from "@/lib/ads/meta-ads-api";
import { metaAdsMissingEnv, readMetaAdsSyncState, syncMetaAds } from "@/lib/ads/meta-ads-sync";
import { loadMetaInstallSpend } from "@/lib/ads/overview";
import { invalidate } from "@/lib/cache";
import { ADS_RANGE_OPTIONS, parseStoreRange } from "@/lib/stores/range";
import { indiaToday } from "@/lib/stores/shared";

/** A sync takes about 10 seconds; one that stopped halfway frees itself after three minutes. */
const PATIENCE = 150_000;

/** Cover local development and missed cron runs without using a manual fetch. */
export async function catchUpDailyAds() {
  const today = indiaToday();
  if (metaAdsMissingEnv().length || Date.now() < Date.parse(`${today}T09:00:00+05:30`)) return;
  const state = await readMetaAdsSyncState(metaAdsAccountId());
  const saved = state.coverage.overview?.savedAt;
  if (state.dailyDay === today || (saved && Date.parse(saved) >= Date.parse(`${today}T00:00:00+05:30`))) return;
  await dailyAdsFetch();
}

/**
 * The day's automatic "Fetch now" (9 AM in India) for Meta and Google: Google's saved copies count as
 * old after a Meta sync, so they are read again too (lib/ads/google-ads.ts). It asks Meta once
 * a day at most: not again when Meta was already fetched that day, and not after a failed try either. It
 * waits for a fetch that is running, so the day's numbers are in once this resolves. No "Fetch now" press is used.
 */
export async function dailyAdsFetch() {
  const giveUp = Date.now() + PATIENCE;
  for (let waited = false; ; waited = true) {
    const result = await syncMetaAds("daily");
    if (result.status !== "skipped" || waited) await invalidate("ads");
    if (result.status !== "skipped") {
      // Part of the same fetch: looks up the type of campaigns that are new, so later reads needn't ask Meta.
      await loadMetaInstallSpend(parseStoreRange({}, indiaToday(), ADS_RANGE_OPTIONS)).catch(() => {});
      return result;
    }
    const { run } = await readMetaAdsSyncState(metaAdsAccountId());
    if (!run || run.expiresAt <= Date.now() || Date.now() > giveUp) return result;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
}
