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

export async function getGrowthSummary(range: StoreRange, today: string): Promise<GrowthSummary> {
  // All time starts at the first download or sign-up, like on the App Users page, with nothing before it.
  // Otherwise both periods come in one read, split here.
  const allTime = range.key === "all";
  const all = await getInstallsComparison({ from: allTime ? null : range.prevFrom, to: range.to, today });
  const days = allTime ? all.days : all.days.filter((d) => d.date >= range.from);
  const earlier = allTime ? [] : all.days.filter((d) => d.date < range.from);
  const before = new Map(earlier.map((d) => [d.date, d]));
  const totals = totalsOf(days);
  const costBefore = totalsOf(earlier).costPerInstall;
  const published = days.flatMap((d) => (d.downloads === null ? [] : [d.downloads]));
  return {
    days,
    totals,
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
