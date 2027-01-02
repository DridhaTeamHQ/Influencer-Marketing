import { dailySnapshot } from "./snapshot";
import { percentChange } from "@/lib/analytics";
import {
  getInstallsComparison,
  sameDaysOf,
  totalsOf,
  type ComparisonDay,
  type ComparisonTotals,
  type InstallsComparison,
} from "@/lib/app-users/comparison";
import { getPlatformCosts, type PlatformCost } from "@/lib/dashboard/platform-costs";
import type { StoreRange } from "@/lib/stores/range";
import { shiftStoreDay } from "@/lib/stores/range";

/**
 * Store downloads, app users and ads for the Dashboard's summary: the App Users page's numbers for
 * these dates, plus how they changed from the same number of days before.
 */
export type GrowthSummary = {
  /** Oldest first. */
  days: ComparisonDay[];
  totals: ComparisonTotals;
  installTrend: ReturnType<typeof installTrendOf>;
  /** Average downloads a day, over the days both stores have published; null when there are none. */
  perDay: number | null;
  same: InstallsComparison["same"];
  /** Last day each store has published, whatever the dates shown. */
  through: InstallsComparison["through"];
  /** Percent change; null means "new" (nothing before), undefined that there's nothing to compare with. */
  change: { downloads?: number | null; users?: number | null; costPerInstall?: number };
  missing: InstallsComparison["missing"];
  /** Install ad costs on Android and iOS; empty without install ads, or when they can't be read. */
  platforms: PlatformCost[];
};

/**
 * Change from the days before, only over days that have a number in both periods: the stores publish
 * days late, so comparing whole periods would always look like a drop. Today isn't over yet, so it's left out.
 * Undefined when our numbers start partway through the earlier period: that isn't a period to compare with.
 */
function changeOf(
  days: ComparisonDay[],
  before: Map<string, ComparisonDay>,
  keys: ("play" | "apple" | "users")[],
  { prevFrom, days: shift }: StoreRange,
  today: string,
) {
  const first = before.get(prevFrom);
  if (!first || keys.some((key) => first[key] === null)) return undefined;
  let [now, then, compared] = [0, 0, 0];
  for (const day of days) {
    if (day.date >= today) continue;
    const earlier = before.get(shiftStoreDay(day.date, -shift));
    for (const key of keys) {
      const [a, b] = [day[key], earlier?.[key] ?? null];
      if (a === null || b === null) continue;
      now += a;
      then += b;
      compared++;
    }
  }
  return compared ? percentChange(now, then) : undefined;
}

/** Daily rows are consecutive. Only compare full days with reports from both networks. */
export function installTrendOf(days: ComparisonDay[], range: StoreRange, today: string) {
  const complete = (d: ComparisonDay) => d.date < today && d.google !== null && d.meta !== null;
  const end = days.findLastIndex(complete);
  if (end < 0) return null;
  const start = range.key === "all" ? end - 6 : days.findIndex((d) => d.date === range.from);
  const length = end - start + 1;
  if (length < 1 || start < length) return null;
  const previous = days.slice(start - length, start);
  const current = days.slice(start, end + 1);
  if (!previous.every(complete) || !current.every(complete)) return null;

  function trend(key: "google" | "meta") {
    const total = (rows: ComparisonDay[]) => rows.reduce((sum, d) => sum + d[key]!, 0);
    const before = total(previous);
    const now = total(current);
    const rate = before ? Number((((now - before) / before) * 100).toFixed(1)) : null;
    return { before, now, rate };
  }
  return {
    google: trend("google"),
    meta: trend("meta"),
    current: [current[0].date, current.at(-1)!.date],
    previous: [previous[0].date, previous.at(-1)!.date],
  };
}

/** Every filter uses the same daily reports, including the previous comparison period. */
export function dailyComparison(today: string) {
  return dailySnapshot(today, "comparison", () => getInstallsComparison({ from: null, to: today, today }));
}

export async function getGrowthSummary(range: StoreRange, today: string): Promise<GrowthSummary> {
  // All time starts at the first download or sign-up, like on the App Users page, with nothing before it.
  // Otherwise both periods come in one read, split here.
  const allTime = range.key === "all";
  const all = await dailyComparison(today);
  const history = allTime ? all.days : all.days.filter((d) => d.date >= range.prevFrom && d.date <= range.to);
  const days = allTime ? history : history.filter((d) => d.date >= range.from);
  const earlier = allTime ? [] : history.filter((d) => d.date < range.from);
  const before = new Map(earlier.map((d) => [d.date, d]));
  const totals = totalsOf(days);
  const costBefore = totalsOf(earlier).costPerInstall;
  const published = days.flatMap((d) => (d.downloads === null ? [] : [d.downloads]));
  return {
    days,
    totals,
    installTrend: installTrendOf(history, range, today),
    perDay: published.length ? published.reduce((a, b) => a + b, 0) / published.length : null,
    // Two platforms: with both missing there are no ads to wait for.
    same: sameDaysOf(days, all.missing.length < 2),
    through: all.through,
    change: {
      downloads: changeOf(days, before, ["play", "apple"], range, today),
      users: changeOf(days, before, ["users"], range, today),
      costPerInstall:
        totals.costPerInstall !== null && costBefore ? (percentChange(totals.costPerInstall, costBefore) ?? undefined) : undefined,
    },
    missing: all.missing,
    platforms: await getPlatformCosts(days, today).catch((e: unknown) => {
      console.warn("[dashboard] platform costs left out:", e);
      return [];
    }),
  };
}
