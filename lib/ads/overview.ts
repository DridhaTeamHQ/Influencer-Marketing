import { cached, ADS_TTL } from "@/lib/cache";
import { googleAdsMissingEnv, loadGoogleAds } from "@/lib/ads/google-ads";
import { metaAdsAccountId, type MetaAdsRow } from "@/lib/ads/meta-ads-api";
import { loadMetaAds } from "@/lib/ads/meta-ads";
import { metaAdsMissingEnv, readMetaAdsDays, readMetaAdsSyncState } from "@/lib/ads/meta-ads-sync";
import { rangeDays, type StoreRange } from "@/lib/stores/range";
import { errorMessage } from "@/lib/stores/shared";

/**
 * The Ads Overview: Meta Ads and Google Ads added together, all from the platforms' own reports.
 *
 * Spend, impressions, clicks and installs are each platform's own numbers, never changed, only added
 * up. Installs are what each platform credits to its ads: Meta's "App installs" and Google's installs
 * of our app (all conversions). Cost per install only looks at days both platforms have numbers for.
 */

/** Both ad accounts report in rupees; a platform in another currency is left out of the totals. */
export const OVERVIEW_CURRENCY = "INR";

export type PlatformKey = "meta" | "google";
export type Totals = { spend: number; impressions: number; clicks: number };
type Day = Totals & { installs: number | null };

export type OverviewCampaign = Totals & { platform: PlatformKey; id: string; name: string; type: string | null; status: string | null };

export type PlatformSummary = {
  key: PlatformKey;
  label: string;
  /** Why the platform isn't in the totals (not connected, no data, other currency); null when it is. */
  missing: string | null;
  /** The latest read failed and a saved copy is shown. */
  stale: string | null;
  updatedAt: Date | null;
  totals: Totals | null;
  /** The same number of days just before; null when it isn't known. */
  prev: Totals | null;
  /** Each day of the range the platform has numbers for; installs null when its count isn't in. */
  days: Map<string, Day>;
  /** Last day of the range it has numbers for. */
  through: string | null;
  /** Installs the platform credits to its ads, and its spend on the same days. */
  installs: { count: number; spend: number; costPerInstall: number | null } | null;
  campaigns: OverviewCampaign[];
  /** Campaign numbers don't cover every day of the range. */
  campaignsPartial: boolean;
};

export type OverviewDay = {
  date: string;
  meta: number | null;
  google: number | null;
  metaInstalls: number | null;
  googleInstalls: number | null;
  /** Spend of every platform in the totals; null when one of them has no numbers for the day. */
  spend: number | null;
  clicks: number | null;
  /** Installs of every platform in the totals; null when one of them has no count for the day. */
  installs: number | null;
};

export type AdsOverviewData = {
  platforms: PlatformSummary[];
  /** The platforms whose numbers are in the totals. */
  included: PlatformSummary[];
  totals: Totals | null;
  prev: Totals | null;
  days: OverviewDay[];
  /** Days every platform has spend and installs for: the only days cost per install looks at. */
  counted: { days: number; spend: number; installs: number; costPerInstall: number | null; through: string | null };
  campaigns: OverviewCampaign[];
};

const empty = (key: PlatformKey, label: string, missing: string): PlatformSummary => ({
  key,
  label,
  missing,
  stale: null,
  updatedAt: null,
  totals: null,
  prev: null,
  days: new Map(),
  through: null,
  installs: null,
  campaigns: [],
  campaignsPartial: false,
});

const otherCurrency = (currency: string) => `Reports in ${currency}, so it isn’t added to the ₹ totals`;

/** Installs a platform credits to its ads, and the spend on the days it has a count for. */
function installTotals(days: Map<string, Day>) {
  const known = [...days.values()].filter((d) => d.installs !== null);
  if (!known.length) return null;
  const count = known.reduce((s, d) => s + (d.installs ?? 0), 0);
  const spend = known.reduce((s, d) => s + d.spend, 0);
  return { count, spend, costPerInstall: count ? spend / count : null };
}

/** Meta's own install count on a day's account row: "App installs" in Ads Manager. */
function metaInstalls(row: MetaAdsRow) {
  const find = (type: string) => row.actions?.find((a) => a.action_type === type)?.value;
  return Number(find("omni_app_install") ?? find("mobile_app_install") ?? 0) || 0;
}

/** Meta's own install count per day, for each saved day of the range. */
async function readMetaInstallDays(range: StoreRange): Promise<[string, number][]> {
  const accountId = metaAdsAccountId();
  const state = await readMetaAdsSyncState(accountId);
  const coverage = state.coverage.actions;
  if (!coverage) return [];
  const rows = await readMetaAdsDays(accountId, "actions", range);
  const byDay = new Map<string, number>();
  for (const row of rows) {
    if (row.date_start) byDay.set(row.date_start, (byDay.get(row.date_start) ?? 0) + metaInstalls(row));
  }
  return rangeDays(range)
    .filter((date) => date >= coverage.from && date <= coverage.to)
    .map((date) => [date, byDay.get(date) ?? 0]);
}

// Cached in Redis; see lib/cache.ts.
export const loadMetaInstallDays = cached("ads-overview:metaInstallDays", readMetaInstallDays, { tags: ["ads"], ttl: ADS_TTL });

async function metaSummary(range: StoreRange): Promise<PlatformSummary> {
  const label = "Meta Ads";
  if (metaAdsMissingEnv().length) return empty("meta", label, "Not connected");
  let loaded: Awaited<ReturnType<typeof loadMetaAds>>;
  let installDays: [string, number][];
  try {
    [loaded, installDays] = await Promise.all([loadMetaAds(range), loadMetaInstallDays(range)]);
  } catch (e) {
    return empty("meta", label, `Couldn’t read the saved Meta Ads data (${errorMessage(e)})`);
  }
  if (!loaded.data) {
    return empty("meta", label, loaded.coverage ? "No saved Meta Ads data for these dates yet" : "Waiting for the first Meta Ads sync");
  }
  const { account, totals, daily, campaigns } = loaded.data;
  if (account.currency !== OVERVIEW_CURRENCY) return empty("meta", label, otherCurrency(account.currency));

  const prev = loaded.partial ? null : loaded.data.prev;
  const installsByDay = new Map(installDays);
  const days = new Map(
    daily.map((d) => [d.date, { spend: d.spend, impressions: d.impressions, clicks: d.linkClicks, installs: installsByDay.get(d.date) ?? null }]),
  );
  return {
    key: "meta",
    label,
    missing: null,
    stale: loaded.error,
    updatedAt: loaded.fetchedAt,
    totals: { spend: totals.spend, impressions: totals.impressions, clicks: totals.linkClicks },
    prev: prev && { spend: prev.spend, impressions: prev.impressions, clicks: prev.linkClicks },
    days,
    through: daily.at(-1)?.date ?? null,
    installs: installTotals(days),
    campaigns: campaigns.map((c) => ({
      platform: "meta",
      id: c.id,
      name: c.name,
      type: null,
      status: null,
      spend: c.spend,
      impressions: c.impressions,
      clicks: c.linkClicks,
    })),
    campaignsPartial: loaded.campaignsPartial,
  };
}

async function googleSummary(range: StoreRange, channelLabel: (channel: string) => string): Promise<PlatformSummary> {
  const label = "Google Ads";
  if (googleAdsMissingEnv().length) return empty("google", label, "Not connected");
  let loaded: Awaited<ReturnType<typeof loadGoogleAds>>;
  try {
    loaded = await loadGoogleAds(range);
  } catch (e) {
    return empty("google", label, `Couldn’t read Google Ads just now (${errorMessage(e)})`);
  }
  const { account, totals, prev, daily, campaigns } = loaded.data;
  if (account.currency !== OVERVIEW_CURRENCY) return empty("google", label, otherCurrency(account.currency));

  const days = new Map(
    daily.map((d) => [d.date, { spend: d.cost, impressions: d.impressions, clicks: d.clicks, installs: d.installs }]),
  );
  return {
    key: "google",
    label,
    missing: null,
    stale: loaded.error,
    updatedAt: loaded.fetchedAt,
    totals: { spend: totals.cost, impressions: totals.impressions, clicks: totals.clicks },
    prev: { spend: prev.cost, impressions: prev.impressions, clicks: prev.clicks },
    days,
    through: daily.at(-1)?.date ?? null,
    installs: installTotals(days),
    campaigns: campaigns.map((c) => ({
      platform: "google",
      id: c.id,
      name: c.name,
      type: channelLabel(c.channel),
      status: c.status && c.status !== "ENABLED" ? c.status : null,
      spend: c.cost,
      impressions: c.impressions,
      clicks: c.clicks,
    })),
    campaignsPartial: false,
  };
}

/** Adds numbers up; null as soon as one of them is null. */
function sumKnown(values: (number | null)[]) {
  let total = 0;
  for (const value of values) {
    if (value === null) return null;
    total += value;
  }
  return total;
}

const addTotals = (list: Totals[]): Totals =>
  list.reduce((a, b) => ({ spend: a.spend + b.spend, impressions: a.impressions + b.impressions, clicks: a.clicks + b.clicks }), {
    spend: 0,
    impressions: 0,
    clicks: 0,
  });

export async function getAdsOverview(range: StoreRange, channelLabel: (channel: string) => string): Promise<AdsOverviewData> {
  const [meta, google] = await Promise.all([metaSummary(range), googleSummary(range, channelLabel)]);
  const platforms = [meta, google];
  const included = platforms.filter((p) => !p.missing);
  const dayOf = (key: PlatformKey, date: string) => included.find((p) => p.key === key)?.days.get(date) ?? null;

  const days: OverviewDay[] = rangeDays(range).map((date) => {
    const parts = included.map((p) => p.days.get(date) ?? null);
    return {
      date,
      meta: dayOf("meta", date)?.spend ?? null,
      google: dayOf("google", date)?.spend ?? null,
      metaInstalls: dayOf("meta", date)?.installs ?? null,
      googleInstalls: dayOf("google", date)?.installs ?? null,
      spend: included.length ? sumKnown(parts.map((d) => d?.spend ?? null)) : null,
      clicks: included.length ? sumKnown(parts.map((d) => d?.clicks ?? null)) : null,
      installs: included.length ? sumKnown(parts.map((d) => d?.installs ?? null)) : null,
    };
  });

  const counted = days.filter((d) => d.spend !== null && d.installs !== null);
  const countedSpend = counted.reduce((s, d) => s + (d.spend ?? 0), 0);
  const countedInstalls = counted.reduce((s, d) => s + (d.installs ?? 0), 0);

  const totals = included.length ? addTotals(included.map((p) => p.totals!)) : null;
  const prevs = included.map((p) => p.prev);
  const prev = included.length && prevs.every((p) => p !== null) ? addTotals(prevs as Totals[]) : null;

  return {
    platforms,
    included,
    totals,
    prev,
    days,
    counted: {
      days: counted.length,
      spend: countedSpend,
      installs: countedInstalls,
      costPerInstall: countedInstalls ? countedSpend / countedInstalls : null,
      through: counted.at(-1)?.date ?? null,
    },
    campaigns: included.flatMap((p) => p.campaigns).sort((a, b) => b.spend - a.spend || b.impressions - a.impressions),
  };
}
