import { createHash } from "node:crypto";
import { cache } from "react";
import { getLinkResults, type LinkResults } from "@/lib/ads/link-results";
import { metaAdsAccountId, type ActionStat, type MetaAdsAccount, type MetaAdsDates, type MetaAdsRow, type MetaAdsSeries } from "@/lib/ads/meta-ads-api";
import { metaAdsSyncAllowance, metaAdsWindowKey, readMetaAdsDays, readMetaAdsSyncState } from "@/lib/ads/meta-ads-sync";
import { prisma } from "@/lib/prisma";
import { META_ADS_PLATFORM } from "@/lib/social/snapshots";
import { rangeDays, type StoreRange } from "@/lib/stores/range";

export type AdTotals = { spend: number; impressions: number; reach: number | null; linkClicks: number };
export type AdDay = { date: string; spend: number; impressions: number; linkClicks: number };
type AdCampaign = AdTotals & { id: string; name: string };

type Overview = {
  account: MetaAdsAccount;
  totals: AdTotals;
  prev: AdTotals | null;
  daily: AdDay[];
  campaigns: AdCampaign[];
};

const reportSeries = {
  traffic: "actions",
  conversions: "actions",
  video: "video",
  adsets: "adsets",
  ads: "ads",
  placements: "placements",
  demographics: "demographics",
  countries: "countries",
  devices: "devices",
} satisfies Record<string, MetaAdsSeries>;

export type MetaAdsReportKey = keyof typeof reportSeries;

export function parseMetaAdsReport(value: string | string[] | undefined): MetaAdsReportKey | undefined {
  if (typeof value === "string" && Object.hasOwn(reportSeries, value)) return value as MetaAdsReportKey;
}

/** Meta's account_status: 1 is active; anything else is shown on the page. */
export const ACCOUNT_STATUS: Record<number, string> = {
  1: "Active",
  2: "Disabled",
  3: "Unsettled (payment due)",
  7: "Pending risk review",
  8: "Pending settlement",
  9: "In grace period",
  100: "Pending closure",
  101: "Closed",
};

const syncState = cache(readMetaAdsSyncState);
const readActionDays = cache((accountId: string, from: string, to: string) =>
  readMetaAdsDays(accountId, "actions", { from, to }),
);
const within = (day: string, { from, to }: MetaAdsDates) => day >= from && day <= to;
const includes = (coverage: MetaAdsDates, { from, to }: MetaAdsDates) => within(from, coverage) && within(to, coverage);
const overlaps = (a: MetaAdsDates, b: MetaAdsDates) => a.from <= b.to && b.from <= a.to;
const num = (value: string | undefined) => Number(value) || 0;

function totalsFor(rows: MetaAdsRow[], dates: MetaAdsDates, exact?: MetaAdsRow): AdTotals {
  const reach = exact?.reach ?? (dates.from === dates.to ? rows[0]?.reach : undefined);
  const totals = { spend: 0, impressions: 0, reach: reach == null ? null : num(reach), linkClicks: 0 };
  for (const row of rows) {
    totals.spend += num(row.spend);
    totals.impressions += num(row.impressions);
    totals.linkClicks += num(row.inline_link_clicks);
  }
  return totals;
}

type ReportedInstalls = { count: number | null; costPerInstall: number | null };
const INSTALL_ACTION_TYPES = ["omni_app_install", "mobile_app_install"];

function reportedNumber(value: string | undefined) {
  const number = value?.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function appInstallsFor(rows: MetaAdsRow[], range: StoreRange) {
  const byDay = new Map<string, ReportedInstalls>();
  let count: number | null = null;
  let spend = 0;
  let completeSpend = true;

  for (const row of rows) {
    if (!row.date_start) continue;
    const spent = reportedNumber(row.spend);
    if (spent === null) completeSpend = false;
    else spend += spent;

    // Meta's grouped app installs can include mobile app installs. Use one metric per day.
    for (const type of INSTALL_ACTION_TYPES) {
      const installs = reportedNumber(row.actions?.find((action) => action.action_type === type)?.value);
      if (installs === null) continue;
      const costPerInstall = installs > 0
        ? reportedNumber(row.cost_per_action_type?.find((action) => action.action_type === type)?.value)
        : null;
      byDay.set(row.date_start, { count: installs, costPerInstall });
      count = (count ?? 0) + installs;
      break;
    }
  }

  // Per-period CPI includes spend from saved days with no reported installs.
  const costPerInstall = range.from === range.to
    ? byDay.get(range.from)?.costPerInstall ?? null
    : completeSpend && count ? spend / count : null;
  return { byDay, count, costPerInstall };
}

const breakdownKeys = {
  campaigns: ["campaign_id", "campaign_name"],
  adsets: ["adset_id", "adset_name"],
  ads: ["ad_id", "ad_name"],
  placements: ["publisher_platform", "platform_position"],
  demographics: ["age", "gender"],
  countries: ["country"],
  devices: ["device_platform"],
} as const;

const entityIdFields = { campaigns: "campaign_id", adsets: "adset_id", ads: "ad_id" } as const;

function groupBreakdowns(rows: MetaAdsRow[], series: keyof typeof breakdownKeys) {
  const fields = breakdownKeys[series];
  const idField = series === "campaigns" || series === "adsets" || series === "ads" ? entityIdFields[series] : undefined;
  const groups = new Map<string, MetaAdsRow[]>();
  for (const row of rows) {
    // Meta's IDs stay the same when an ad or campaign is renamed.
    const entityId = idField && row[idField];
    const key = entityId ?? JSON.stringify(fields.map((field) => row[field]));
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** Older exact-range snapshots can keep a view populated until its first daily sync. */
async function legacyReport<T>(accountId: string, range: StoreRange, suffix = "") {
  const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
  if (!token) return null;
  const credentials = createHash("sha256").update(`act_${accountId}`).update(":").update(token).digest("hex");
  const row = await prisma.socialSnapshot.findUnique({
    where: { platform_key: { platform: META_ADS_PLATFORM, key: `ads:${credentials}:${metaAdsWindowKey(range)}${suffix}` } },
    select: { data: true, fetchedAt: true },
  });
  return row?.data && row.fetchedAt ? { data: row.data as T, fetchedAt: row.fetchedAt } : null;
}

/** All dashboard reads use saved database rows. Only the cron and Fetch now contact Meta. */
export async function loadMetaAds(range: StoreRange) {
  const accountId = metaAdsAccountId();
  const state = await syncState(accountId);
  const allowance = metaAdsSyncAllowance(state);
  const coverage = state.coverage.overview;
  const campaignCoverage = state.coverage.campaigns;
  const actionCoverage = state.coverage.actions;
  const error = state.error ?? null;
  if (!coverage || !state.account) {
    const saved = await legacyReport<Overview>(accountId, range);
    return {
      data: saved?.data ?? null, fetchedAt: saved?.fetchedAt ?? null, error, allowance,
      partial: false, campaignsPartial: false, coverage, appInstalls: null,
    };
  }
  if (!overlaps(coverage, range)) {
    return { data: null, fetchedAt: new Date(coverage.savedAt), error, allowance, partial: true, campaignsPartial: false, coverage, appInstalls: null };
  }

  const previous = { from: range.prevFrom, to: range.prevTo };
  const hasPrevious = includes(coverage, previous);
  const dailyRange = { from: hasPrevious ? previous.from : range.from, to: range.to };
  const actionDays = actionCoverage && overlaps(actionCoverage, range);
  const [allRows, campaignRows, actionRows] = await Promise.all([
    readMetaAdsDays(accountId, "overview", dailyRange),
    campaignCoverage && overlaps(campaignCoverage, range) ? readMetaAdsDays(accountId, "campaigns", range) : [],
    actionDays ? readActionDays(accountId, range.from, range.to) : [],
  ]);
  const rows = allRows.filter((row) => row.date_start && within(row.date_start, range));
  const byDay = new Map(rows.map((row) => [row.date_start, row]));
  const partial = !includes(coverage, range);
  const campaignsPartial = !campaignCoverage || !includes(campaignCoverage, range) || Boolean(state.missed?.includes("campaigns"));
  const campaignReach = campaignsPartial ? undefined : state.campaignReach?.[metaAdsWindowKey(range)];

  const data: Overview = {
    account: state.account,
    totals: totalsFor(rows, range, partial ? undefined : state.exact?.[metaAdsWindowKey(range)]),
    prev: hasPrevious
      ? totalsFor(allRows.filter((row) => row.date_start && within(row.date_start, previous)), previous, state.exact?.[metaAdsWindowKey(previous)])
      : null,
    daily: rangeDays(range).filter((date) => within(date, coverage)).map((date) => {
      const row = byDay.get(date);
      return { date, spend: num(row?.spend), impressions: num(row?.impressions), linkClicks: num(row?.inline_link_clicks) };
    }),
    campaigns: [...groupBreakdowns(campaignRows, "campaigns")].map(([id, campaign]) => ({
      id,
      name: campaign.at(-1)?.campaign_name ?? "(no name)",
      ...totalsFor(campaign, range, campaignReach?.[id]),
    })).sort((a, b) => b.spend - a.spend),
  };
  return {
    data, fetchedAt: new Date(coverage.savedAt), error, allowance, coverage, partial,
    campaignsPartial,
    appInstalls: actionDays ? {
      ...appInstallsFor(actionRows, range),
      partial: !includes(actionCoverage, range),
      stale: Boolean(state.missed?.includes("actions")),
    } : null,
  };
}

function sumActions(rows: MetaAdsRow[], field: keyof Pick<
  MetaAdsRow, "actions" | "action_values" | "outbound_clicks" | "video_play_actions" | "video_thruplay_watched_actions" | "video_p100_watched_actions"
>): ActionStat[] {
  const sums = new Map<string, number>();
  for (const row of rows) {
    for (const stat of row[field] ?? []) sums.set(stat.action_type, (sums.get(stat.action_type) ?? 0) + num(stat.value));
  }
  return [...sums].map(([action_type, value]) => ({ action_type, value: String(value) }));
}

function accountDetail(
  series: "actions" | "video",
  rows: MetaAdsRow[],
  range: StoreRange,
  exact: MetaAdsRow | undefined,
): MetaAdsRow[] {
  if (!rows.length) return [];
  const singleDay = range.from === range.to;
  if (series === "video") {
    return [{
      video_play_actions: sumActions(rows, "video_play_actions"),
      video_thruplay_watched_actions: sumActions(rows, "video_thruplay_watched_actions"),
      video_p100_watched_actions: sumActions(rows, "video_p100_watched_actions"),
      video_avg_time_watched_actions: exact?.video_avg_time_watched_actions ?? (singleDay ? rows[0].video_avg_time_watched_actions : undefined),
    }];
  }

  const actions = sumActions(rows, "actions");
  const spend = rows.reduce((total, row) => total + num(row.spend), 0);
  const reportedCosts = new Set(rows.flatMap((row) => row.cost_per_action_type?.map((stat) => stat.action_type) ?? []));
  return [{
    frequency: exact?.frequency,
    outbound_clicks: sumActions(rows, "outbound_clicks"),
    actions,
    action_values: sumActions(rows, "action_values"),
    cost_per_action_type: singleDay ? rows[0].cost_per_action_type : actions
      .filter(({ action_type, value }) => num(value) > 0 && reportedCosts.has(action_type))
      .map(({ action_type, value }) => ({ action_type, value: String(spend / num(value)) })),
  }];
}

function rollUpBreakdown(rows: MetaAdsRow[], series: Exclude<MetaAdsSeries, "overview" | "actions" | "video">, range: StoreRange) {
  return [...groupBreakdowns(rows, series).values()].map((group) => {
    const { spend, impressions, reach, linkClicks } = totalsFor(group, range);
    return {
      ...group.at(-1),
      spend: String(spend),
      impressions: String(impressions),
      reach: reach == null ? undefined : String(reach),
      inline_link_clicks: String(linkClicks),
    };
  });
}

export async function loadMetaAdsDetail(report: MetaAdsReportKey, range: StoreRange) {
  const accountId = metaAdsAccountId();
  const state = await syncState(accountId);
  const series = reportSeries[report];
  const coverage = state.coverage[series];
  if (!coverage) {
    const saved = await legacyReport<MetaAdsRow[]>(accountId, range, `:detail:${report}`);
    return saved && { data: saved.data, partial: false, stale: true };
  }
  const partial = !includes(coverage, range);
  const rows = overlaps(coverage, range)
    ? await (series === "actions" ? readActionDays(accountId, range.from, range.to) : readMetaAdsDays(accountId, series, range))
    : [];
  let exact = partial ? undefined : state.exact?.[metaAdsWindowKey(range)];
  if (series === "actions" && range.from === range.to && !exact) {
    [exact] = await readMetaAdsDays(accountId, "overview", range);
  }
  const data = series === "actions" || series === "video"
    ? accountDetail(series, rows, range, exact)
    : rollUpBreakdown(rows, series, range);
  return { data, partial, stale: Boolean(state.missed?.includes(series)) };
}

/** Clicks on /r/meta and Google Play installs from the link's utm_source. */
export const META_LINK_CODE = "meta";
export type MetaResults = LinkResults;
export const getMetaResults = (range: StoreRange) => getLinkResults(META_LINK_CODE, range);
