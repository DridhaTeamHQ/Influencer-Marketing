import { loadMetaRegistrationDays, type AdsOverviewData, type PlatformKey } from "@/lib/ads/overview";
import type { GrowthSummary } from "@/lib/dashboard/growth";
import { ADS_RANGE_OPTIONS, parseStoreRange, type StoreRange } from "@/lib/stores/range";

/**
 * From seeing an install ad to still using the app, per ad platform. Only what a platform credits to
 * its own ads counts, so a step is null when nobody records it:
 *
 * - Google Ads only gets installs from our app; no sign-up event is set up there.
 * - Nothing records who opens the app again after 7 or 30 days. The CMS has a last login, but that
 *   only changes when someone signs in again, not when they open the app.
 */
export type AdFunnel = {
  key: PlatformKey;
  label: string;
  /** Why the platform has no numbers at all; null when it has. */
  missing: string | null;
  impressions: number | null;
  installs: number | null;
  registered: number | null;
  day7: number | null;
  day30: number | null;
};

/** The sign-ups Meta credits to its install ads in these dates; null when it has no count for them. */
export async function getMetaRegistered(range: StoreRange, today: string) {
  // Always all data: one cached copy for every range.
  const all = await loadMetaRegistrationDays(parseStoreRange({}, today, ADS_RANGE_OPTIONS)).catch(() => []);
  const days = all.filter(([date]) => date >= range.from && date <= range.to);
  return days.length ? days.reduce((s, [, n]) => s + n, 0) : null;
}

export async function getAdFunnels(
  growth: Promise<GrowthSummary>,
  overview: Promise<AdsOverviewData>,
  metaRegistered: Promise<number | null>,
): Promise<AdFunnel[]> {
  const [{ totals }, ads, registered] = await Promise.all([growth, overview, metaRegistered]);

  return (["meta", "google"] as const).map((key) => {
    const platform = ads.platforms.find((p) => p.key === key);
    const missing = platform ? platform.missing : "Not connected";
    const campaigns = (platform?.campaigns ?? []).filter((c) => c.kind === "installs");
    return {
      key,
      label: key === "meta" ? "Meta Ads" : "Google Ads",
      missing,
      impressions: missing ? null : campaigns.reduce((s, c) => s + c.impressions, 0),
      // The Dashboard's own install counts, so every box says the same.
      installs: missing ? null : totals[key],
      registered: key === "meta" && !missing ? registered : null,
      day7: null,
      day30: null,
    };
  });
}
