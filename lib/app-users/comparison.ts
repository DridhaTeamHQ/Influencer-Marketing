import { getAdsOverview, type PlatformKey } from "@/lib/ads/overview";
import { getAppUserStats } from "@/lib/app-users/stats";
import { ADS_RANGE_OPTIONS, parseStoreRange, shiftStoreDay } from "@/lib/stores/range";
import { getStoreDownloadDays, type StoreDownloadDays } from "@/lib/stores/stats";

/**
 * Installs as every source counts them, side by side: what the stores say was downloaded, what Meta
 * and Google say their ads brought, and the accounts really made in the app.
 *
 * These are different counts of the same people, so stores, ads and app users are never added
 * together. The stores publish days late, so totals of different sources can cover different days:
 * `same` adds up only the days every source has, and is the one to compare.
 *
 * Ads and sign-ups are on India days. The stores' days are their own: Google Play's run on US Pacific
 * time (about 1 PM to 1 PM in India), so a single day can have more sign-ups than downloads.
 *
 * Costs follow the Ads Overview: only spend on install campaigns, in rupees, over the installs Meta
 * and Google count. The cost per app user divides the same spend by the new accounts of the days
 * that had any: accounts from before the ads started would make it look cheaper than it was.
 */

/** Null when a source has no number: not published yet, or before it started. */
export type ComparisonTotals = {
  play: number | null;
  apple: number | null;
  /** Both stores; on a single day, null while one of them hasn't published it. */
  downloads: number | null;
  meta: number | null;
  google: number | null;
  /** Meta + Google; on a single day, null when one of them has no count for it. */
  ads: number | null;
  /** New accounts in the app: android + ios + unknown. */
  users: number | null;
  android: number | null;
  ios: number | null;
  /** No device id in the CMS, so the platform is unknown. */
  unknown: number | null;
  /** The part of `users` that entered a referral code. */
  referred: number | null;
  /** Spend on install campaigns (Meta + Google); on a single day, null when one of them has none saved. */
  spend: number | null;
  /** The part of `spend` of each platform. */
  metaSpend: number | null;
  googleSpend: number | null;
  /** Spend on clicks campaigns: never part of `spend` or of the costs. */
  clicksSpend: number | null;
  costPerInstall: number | null;
  costPerUser: number | null;
  /** The accounts `costPerUser` divides by: those of days with install spend. */
  paidUsers: number | null;
};

export type ComparisonDay = ComparisonTotals & { date: string };

export type InstallsComparison = {
  /** Oldest first. */
  days: ComparisonDay[];
  /** Everything each source has in these dates. */
  totals: ComparisonTotals;
  /** Only the days every source has numbers for; null when there are none. */
  same: { from: string; to: string; days: number; totals: ComparisonTotals } | null;
  /** Last day each store has published, and of the newest saved sign-up, whatever the dates shown. */
  through: { play: string | null; apple: string | null; users: string | null };
  /** Ad platforms left out, and why. */
  missing: { key: PlatformKey; label: string; reason: string }[];
  /** All saved app users, any date. */
  saved: number;
};

/** Adds up the numbers there are; null when there are none. */
function sumOf(values: (number | null)[]) {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

type CostInput = Pick<ComparisonTotals, "spend" | "ads" | "users">;

/** Costs over some days, each count only against the spend of days that have both. */
function costsOf(days: CostInput[]) {
  const divide = (known: CostInput[], key: "ads" | "users") => {
    const spend = sumOf(known.map((d) => d.spend));
    const count = sumOf(known.map((d) => d[key]));
    return { cost: spend && count ? spend / count : null, count };
  };
  const paid = divide(days.filter((d) => d.spend && d.users !== null), "users");
  return {
    spend: sumOf(days.map((d) => d.spend)),
    costPerInstall: divide(days.filter((d) => d.spend !== null && d.ads !== null), "ads").cost,
    costPerUser: paid.cost,
    paidUsers: paid.count,
  };
}

export function totalsOf(days: ComparisonDay[]): ComparisonTotals {
  const sum = (key: keyof ComparisonTotals) => sumOf(days.map((d) => d[key]));
  const [play, apple, meta, google] = [sum("play"), sum("apple"), sum("meta"), sum("google")];
  return {
    play,
    apple,
    downloads: sumOf([play, apple]),
    meta,
    google,
    ads: sumOf([meta, google]),
    users: sum("users"),
    android: sum("android"),
    ios: sum("ios"),
    unknown: sum("unknown"),
    referred: sum("referred"),
    metaSpend: sum("metaSpend"),
    googleSpend: sum("googleSpend"),
    clicksSpend: sum("clicksSpend"),
    ...costsOf(days),
  };
}

/**
 * The days every source has numbers for, added up; null when there are none. Without any ad platform
 * connected (`hasAds` false), the days are still comparable between stores and app users.
 */
export function sameDaysOf(days: ComparisonDay[], hasAds: boolean): InstallsComparison["same"] {
  const same = days.filter((d) => d.downloads !== null && d.users !== null && (d.ads !== null || !hasAds));
  return same.length ? { from: same[0]!.date, to: same.at(-1)!.date, days: same.length, totals: totalsOf(same) } : null;
}

/** A store's downloads on a day; a day inside its report without a row had none. */
const downloadsOn = (store: StoreDownloadDays, day: string) =>
  store.from && store.to && day >= store.from && day <= store.to ? (store.byDay.get(day) ?? 0) : null;

/** `from` null means from the first download or sign-up. `to` is inclusive. */
export async function getInstallsComparison({
  from,
  to,
  today,
  savedOnly = false,
}: {
  from: string | null;
  to: string;
  today: string;
  /** Never asks Meta: only what its last sync saved. */
  savedOnly?: boolean;
}): Promise<InstallsComparison> {
  const [play, apple, ads, signups] = await Promise.all([
    getStoreDownloadDays("GOOGLE_PLAY"),
    getStoreDownloadDays("APP_STORE"),
    // Always the Ads Overview's own "All data" range: same numbers as that page, and one cached
    // copy for every range here, instead of asking Meta and Google again for each.
    getAdsOverview(parseStoreRange({}, today, ADS_RANGE_OPTIONS), (channel) => channel, { savedOnly }),
    getAppUserStats({ from: null, to }),
  ]);
  const adsByDay = new Map(ads.days.map((d) => [d.date, d]));
  const installSpendOn = (key: PlatformKey, day: string) =>
    ads.included.find((p) => p.key === key)?.days.get(day)?.installSpend ?? null;
  // Days after the newest saved sign-up have no number yet, rather than 0.
  const lastSignup = signups.latestJoinedAt?.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) ?? "";
  const usersByDay = new Map(signups.days.filter((d) => d.date <= lastSignup).map((d) => [d.date, d]));
  // Nothing exists before the first download or sign-up, so earlier dates would only be empty rows.
  const first = [play.from, apple.from, signups.days[0]?.date ?? null].filter((d) => d !== null).sort()[0];

  const stores = [play, apple].filter((s) => s.to !== null);
  const published = (day: string) => stores.length > 0 && stores.every((s) => day <= s.to!);

  const days: ComparisonDay[] = [];
  if (first) {
    for (let day = from && from > first ? from : first; day <= to; day = shiftStoreDay(day, 1)) {
      const ad = adsByDay.get(day);
      const user = usersByDay.get(day);
      const parts = { play: downloadsOn(play, day), apple: downloadsOn(apple, day) };
      const cost: CostInput = { spend: ad?.installSpend ?? null, ads: ad?.installs ?? null, users: user?.total ?? null };
      days.push({
        date: day,
        ...parts,
        downloads: published(day) ? sumOf([parts.play, parts.apple]) : null,
        meta: ad?.metaInstalls ?? null,
        google: ad?.googleInstalls ?? null,
        ads: cost.ads,
        users: cost.users,
        android: user?.android ?? null,
        ios: user?.ios ?? null,
        unknown: user?.unknown ?? null,
        referred: user?.referred ?? null,
        metaSpend: installSpendOn("meta", day),
        googleSpend: installSpendOn("google", day),
        clicksSpend: ad && ad.spend !== null && ad.installSpend !== null ? Math.max(0, ad.spend - ad.installSpend) : null,
        ...costsOf([cost]),
      });
    }
  }

  return {
    days,
    totals: totalsOf(days),
    same: sameDaysOf(days, ads.included.length > 0),
    through: { play: play.to, apple: apple.to, users: lastSignup || null },
    missing: ads.platforms.flatMap((p) => (p.missing ? [{ key: p.key, label: p.label, reason: p.missing }] : [])),
    saved: signups.saved,
  };
}
