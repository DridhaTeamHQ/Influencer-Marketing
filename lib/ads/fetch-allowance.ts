import { metaAdsAccountId } from "@/lib/ads/meta-ads-api";
import { metaAdsSyncAllowance, readMetaAdsSyncState } from "@/lib/ads/meta-ads-sync";
import { fetchAllowance, GOOGLE_ADS_PLATFORM } from "@/lib/social/snapshots";

/** What the "Fetch now" buttons show: presses left today, and why one can't be pressed now. */
export type AdsFetchAllowance = { left: number; limit: number; blocked?: string };

/** Google Ads: MANUAL_FETCHES_PER_DAY presses a day, counted like the Instagram and Facebook pages. */
async function googleAdsFetchAllowance(): Promise<AdsFetchAllowance> {
  const { left, limit } = await fetchAllowance(GOOGLE_ADS_PLATFORM);
  return { left, limit };
}

/**
 * "Fetch now" on the Ads tabs refreshes Meta and Google together and uses a press from each, so it
 * has as many left as the platform with fewer.
 */
export async function allAdsFetchAllowance(): Promise<AdsFetchAllowance> {
  const [meta, google] = await Promise.all([
    readMetaAdsSyncState(metaAdsAccountId()).then(metaAdsSyncAllowance),
    googleAdsFetchAllowance(),
  ]);
  return { left: Math.min(meta.left, google.left), limit: Math.min(meta.limit, google.limit), blocked: meta.blocked };
}
