import { loadMetaInstallPhoneDays, type PhonePlatform } from "@/lib/ads/overview";
import type { ComparisonDay } from "@/lib/app-users/comparison";
import { ADS_RANGE_OPTIONS, parseStoreRange } from "@/lib/stores/range";

/**
 * What an install and a new app user cost on Android and on iOS: install ads only, like every other
 * cost on the Dashboard. Google's App campaigns are for our Android app; Meta's are split by the
 * platform in the campaign's name.
 *
 * New users are everyone who joined on a day the platform had install ads, also those who came
 * without an ad: we can't tell them apart, so the real cost per user is higher.
 */

type Sums = { spend: number; installs: number | null; costPerInstall: number | null };
export type NetworkCost = Sums & { key: "google" | "meta"; label: string };
export type PlatformCost = Sums & {
  key: PhonePlatform;
  label: string;
  /** New app users on the platform's ad days; null when that isn't known. */
  users: number | null;
  costPerUser: number | null;
  /** The ad platforms behind it, most spent first. */
  networks: NetworkCost[];
};

const LABELS: Record<PhonePlatform, string> = { android: "Android", ios: "iOS", unknown: "Not in the campaign’s name" };

type Entry = { date: string; phone: PhonePlatform; network: "google" | "meta"; spend: number; installs: number | null };

/** Installs only against the spend of days that have an install count. */
function sumsOf(entries: Entry[]): Sums {
  const known = entries.filter((e) => e.installs !== null);
  const installs = known.length ? known.reduce((s, e) => s + e.installs!, 0) : null;
  const knownSpend = known.reduce((s, e) => s + e.spend, 0);
  return {
    spend: entries.reduce((s, e) => s + e.spend, 0),
    installs,
    costPerInstall: installs && knownSpend ? knownSpend / installs : null,
  };
}

/** `days`: the days to add up, from getInstallsComparison. */
export async function getPlatformCosts(days: ComparisonDay[], today: string): Promise<PlatformCost[]> {
  // Always all data, like the comparison itself: one cached copy for every range.
  const meta = new Map((await loadMetaInstallPhoneDays(parseStoreRange({}, today, ADS_RANGE_OPTIONS))).map((d) => [d.date, d.phones]));
  const entries = days.flatMap((d): Entry[] => [
    ...(d.googleSpend ? [{ date: d.date, phone: "android" as const, network: "google" as const, spend: d.googleSpend, installs: d.google }] : []),
    // Left out of the totals too when Meta has no number for the day.
    ...(d.metaSpend === null
      ? []
      : (meta.get(d.date) ?? []).map((p) => ({ date: d.date, phone: p.phone, network: "meta" as const, spend: p.spend, installs: p.installs }))),
  ]);

  return (["android", "ios", "unknown"] as const).flatMap((key) => {
    const own = entries.filter((e) => e.phone === key && (e.spend || e.installs));
    if (!own.length) return [];
    const adDays = new Set(own.filter((e) => e.spend).map((e) => e.date));
    const joined = key === "unknown" ? [] : days.filter((d) => adDays.has(d.date) && d[key] !== null);
    const users = joined.length ? joined.reduce((s, d) => s + (d[key] ?? 0), 0) : null;
    const joinedDays = new Set(joined.map((d) => d.date));
    const userSpend = own.filter((e) => joinedDays.has(e.date)).reduce((s, e) => s + e.spend, 0);
    return [
      {
        key,
        label: LABELS[key],
        ...sumsOf(own),
        users,
        costPerUser: users && userSpend ? userSpend / users : null,
        networks: (["google", "meta"] as const)
          .map((network) => ({ network, parts: own.filter((e) => e.network === network) }))
          .filter(({ parts }) => parts.length)
          .map(({ network, parts }) => ({ key: network, label: network === "google" ? "Google" : "Meta", ...sumsOf(parts) }))
          .sort((a, b) => b.spend - a.spend),
      },
    ];
  });
}
