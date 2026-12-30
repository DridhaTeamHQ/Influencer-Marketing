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

type Sums = {
  spend: number;
  installs: number | null;
  /** The part of `spend` on days with an install count: what `costPerInstall` divides. */
  countedSpend: number;
  costPerInstall: number | null;
};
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
    countedSpend: knownSpend,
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

export type AdCell = { spend: number | null; installs: number | null; costPerInstall: number | null; costPerUser: number | null };
export type AdGrid = {
  columns: { key: PhonePlatform | "total"; label: string }[];
  rows: { key: NetworkCost["key"] | "total"; label: string; cells: AdCell[] }[];
};

/**
 * The same costs as a grid: Meta and Google down the side, Android and iOS across, with totals.
 *
 * "No platform" has what a network reports without saying Android or iOS: campaigns without either in
 * their name, and installs in its own total that are in none of its install campaigns. It's always
 * there, also at 0, so the columns add up to the total.
 *
 * An app user's account doesn't say which ad brought them. So with both networks advertising on a
 * phone platform, only their total has a cost per user; a network on its own there has the total's.
 */
export function adGridOf(
  phones: PlatformCost[],
  /** The Dashboard's own overall costs, so the last cell always agrees with them. */
  overall: { costPerInstall: number | null; costPerUser: number | null } & Record<NetworkCost["key"], number | null>,
  /** Ad platforms that couldn't be read: their numbers are unknown, not 0. */
  missing: NetworkCost["key"][],
): AdGrid {
  /** Installs in the networks' own totals that no campaign accounts for. Google's counts have decimals: ignore rounding. */
  const unplaced = (networks: NetworkCost["key"][]) =>
    networks.reduce((sum, key) => {
      const placed = phones.flatMap((p) => p.networks).reduce((s, n) => s + (n.key === key ? (n.installs ?? 0) : 0), 0);
      const left = (overall[key] ?? 0) - placed;
      return left > 0.05 ? sum + left : sum;
    }, 0);
  const spenders = (list: PlatformCost[]) => new Set(list.flatMap((p) => p.networks.filter((n) => n.spend).map((n) => n.key)));

  const cell = (network: NetworkCost["key"] | "total", column: PhonePlatform | "total"): AdCell => {
    if (network !== "total" && missing.includes(network)) return { spend: null, installs: null, costPerInstall: null, costPerUser: null };
    const inColumn = phones.filter((p) => column === "total" || p.key === column);
    const parts = inColumn.flatMap((p) => p.networks.filter((n) => network === "total" || n.key === network));
    const known = parts.filter((n) => n.installs !== null);
    const extra =
      column === "unknown" || column === "total"
        ? unplaced((["meta", "google"] as const).filter((key) => (network === "total" || network === key) && !missing.includes(key)))
        : 0;
    const installs = known.reduce((s, n) => s + n.installs!, 0) + extra;
    const countedSpend = known.reduce((s, n) => s + n.countedSpend, 0);
    const whole = network === "total" && column === "total";
    const usersCost = column === "total" ? overall.costPerUser : (inColumn[0]?.costPerUser ?? null);
    const networks = spenders(inColumn);
    const alone = network === "total" || (networks.size === 1 && networks.has(network));
    return {
      spend: parts.reduce((s, n) => s + n.spend, 0),
      // No ads is 0 installs; ads without any install count is not known.
      installs: parts.length && !known.length && !extra ? null : installs,
      costPerInstall: whole ? overall.costPerInstall : installs && countedSpend ? countedSpend / installs : null,
      costPerUser: alone ? usersCost : null,
    };
  };

  const columns = [
    { key: "android" as const, label: LABELS.android },
    { key: "ios" as const, label: LABELS.ios },
    { key: "unknown" as const, label: "No platform" },
    { key: "total" as const, label: "Total" },
  ];
  return {
    columns,
    rows: ([["meta", "Meta"], ["google", "Google"], ["total", "Total"]] as const).map(([key, label]) => ({
      key,
      label,
      cells: columns.map((c) => cell(key, c.key)),
    })),
  };
}
