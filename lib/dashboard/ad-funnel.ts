import { loadMetaRegistrationDays, type AdsOverviewData, type PhoneCounts, type PlatformKey } from "@/lib/ads/overview";
import type { GrowthSummary } from "@/lib/dashboard/growth";
import { adGridOf } from "@/lib/dashboard/platform-costs";
import { ADS_RANGE_OPTIONS, parseStoreRange, type StoreRange } from "@/lib/stores/range";

/**
 * From seeing an install ad to using the app, per ad platform, with what each step cost. A step is
 * null when nobody records it:
 *
 * - Google Ads only gets installs from our app, no sign-ups. Its registered users are everyone who
 *   joined on its ad days on the phones it advertises on (see adGridOf): the most it can have brought.
 * - Nothing records who opens the app again after 7 or 30 days. The CMS has a last login, but that
 *   only changes when someone signs in again, not when they open the app.
 */
export type AdFunnel = {
  key: PlatformKey;
  label: string;
  /** Why the platform has no numbers at all; null when it has. */
  missing: string | null;
  impressions: number | null;
  clicks: number | null;
  installs: number | null;
  registered: number | null;
  /** `registered` is the most it can be, not the platform's own count. */
  registeredAtMost: boolean;
  day7: number | null;
  day30: number | null;
  spend: number | null;
  costPerInstall: number | null;
  costPerUser: number | null;
};

/** The sign-ups Meta credits to its install ads in these dates, per phone platform; null when it has no count for them. */
export async function getMetaRegistered(range: StoreRange, today: string): Promise<PhoneCounts | null> {
  // Always all data: one cached copy for every range.
  const all = await loadMetaRegistrationDays(parseStoreRange({}, today, ADS_RANGE_OPTIONS)).catch(() => []);
  const days = all.filter(([date]) => date >= range.from && date <= range.to);
  const sum = (phone: keyof PhoneCounts) => days.reduce((s, [, n]) => s + n[phone], 0);
  return days.length ? { android: sum("android"), ios: sum("ios"), unknown: sum("unknown") } : null;
}

export async function getAdFunnels(
  growth: Promise<GrowthSummary>,
  overview: Promise<AdsOverviewData>,
  metaRegistered: Promise<PhoneCounts | null>,
): Promise<AdFunnel[]> {
  const [{ totals, platforms, missing: unread }, ads, registered] = await Promise.all([growth, overview, metaRegistered]);
  // The table's own numbers, so the two boxes always agree.
  const grid = adGridOf(platforms, totals, unread.map((m) => m.key), registered);

  return (["meta", "google"] as const).map((key) => {
    const platform = ads.platforms.find((p) => p.key === key);
    const missing = platform ? platform.missing : "Not connected";
    const total = grid.rows.find((row) => row.key === key)!.cells.at(-1)!;
    const campaigns = (platform?.campaigns ?? []).filter((c) => c.kind === "installs");
    return {
      key,
      label: key === "meta" ? "Meta Ads" : "Google Ads",
      missing,
      impressions: missing ? null : campaigns.reduce((s, c) => s + c.impressions, 0),
      clicks: missing ? null : campaigns.reduce((s, c) => s + c.clicks, 0),
      // The Dashboard's own install counts, so every box says the same.
      installs: missing ? null : totals[key],
      registered: missing ? null : total.registered,
      registeredAtMost: key === "google",
      day7: null,
      day30: null,
      spend: missing ? null : key === "meta" ? totals.metaSpend : totals.googleSpend,
      costPerInstall: missing ? null : total.costPerInstall,
      costPerUser: missing ? null : total.costPerUser,
    };
  });
}
