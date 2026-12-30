const GRAPH = "https://graph.facebook.com";
const VERSION = "v26.0";
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80004]);
const MAX_REQUESTS_PER_SYNC = 32;
const MAX_PAGES_PER_REPORT = 8;
const FIELDS = "spend,impressions,reach,inline_link_clicks";

export const metaAdsAccountId = () => (process.env.META_ADS_ACCOUNT_ID ?? "").trim().replace(/^act_/, "");

export type MetaAdsDates = { from: string; to: string };

export type MetaAdsAccount = { name: string; currency: string; timezone: string; status: number };

export type ActionStat = { action_type: string; value: string };
export type MetaAdsRow = Partial<Record<
  "date_start" | "date_stop" | "spend" | "impressions" | "reach" | "inline_link_clicks" | "frequency" |
  "campaign_id" | "campaign_name" | "adset_id" | "adset_name" | "ad_id" | "ad_name" |
  "publisher_platform" | "platform_position" | "age" | "gender" | "country" | "device_platform",
  string
>> & {
  actions?: ActionStat[];
  action_values?: ActionStat[];
  cost_per_action_type?: ActionStat[];
  outbound_clicks?: ActionStat[];
  video_play_actions?: ActionStat[];
  video_thruplay_watched_actions?: ActionStat[];
  video_avg_time_watched_actions?: ActionStat[];
  video_p100_watched_actions?: ActionStat[];
};

const dailyQueries = {
  overview: { level: "account", fields: `${FIELDS},frequency` },
  campaigns: { level: "campaign", fields: `campaign_id,campaign_name,${FIELDS}` },
  /** Meta's install count per campaign, for cost per install by campaign. */
  campaignInstalls: { level: "campaign", fields: "campaign_id,campaign_name,spend,actions", action_breakdowns: "action_type" },
  /** Each ad set with the campaign it belongs to and Meta's install count, for the groups inside a campaign. */
  adsetInstalls: {
    level: "adset",
    fields: `campaign_id,adset_id,adset_name,${FIELDS},actions`,
    action_breakdowns: "action_type",
  },
  actions: {
    level: "account",
    fields: "spend,outbound_clicks,actions,action_values,cost_per_action_type",
    action_breakdowns: "action_type",
  },
  video: {
    level: "account",
    fields: "video_play_actions,video_thruplay_watched_actions,video_avg_time_watched_actions,video_p100_watched_actions",
  },
  adsets: { level: "adset", fields: `campaign_name,adset_id,adset_name,${FIELDS}` },
  ads: { level: "ad", fields: `adset_name,ad_id,ad_name,${FIELDS}` },
  placements: { level: "account", breakdowns: "publisher_platform,platform_position", fields: FIELDS },
  demographics: { level: "account", breakdowns: "age,gender", fields: FIELDS },
  countries: { level: "account", breakdowns: "country", fields: FIELDS },
  devices: { level: "account", breakdowns: "device_platform", fields: FIELDS },
  /** Each ad with its ad set and Meta's install count, for the ads inside an ad set. Last: the reports above matter more if the sync has to stop. */
  adInstalls: {
    level: "ad",
    fields: `campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,${FIELDS},actions`,
    action_breakdowns: "action_type",
  },
};

export type MetaAdsSeries = keyof typeof dailyQueries;
export const META_ADS_SERIES = Object.keys(dailyQueries) as MetaAdsSeries[];

type InsightsPage = { data: MetaAdsRow[]; paging?: { next?: string } };
type GraphError = { error?: { message?: string; code?: number } };
type ApiUsage = { call_count?: number; total_cputime?: number; total_time?: number; estimated_time_to_regain_access?: number };

export class MetaAdsSyncStopped extends Error {}

function cooldownFrom(response: Response, code?: number) {
  let usage: ApiUsage[] = [];
  try {
    usage = Object.values(JSON.parse(response.headers.get("x-business-use-case-usage") ?? "{}") as Record<string, ApiUsage[]>)
      .flat().filter((entry) => entry && typeof entry === "object");
  } catch {
    // Some Graph responses omit usage information.
  }
  const throttled = response.status === 429 || (code !== undefined && RATE_LIMIT_CODES.has(code));
  const nearLimit = usage.some((entry) => Math.max(entry.call_count ?? 0, entry.total_cputime ?? 0, entry.total_time ?? 0) >= 90);
  if (!throttled && !nearLimit) return 0;

  const now = Date.now();
  const retryAfter = response.headers.get("retry-after");
  const retryMs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter ?? "") - now;
  const estimatedMs = Math.max(0, ...usage.map((entry) => entry.estimated_time_to_regain_access ?? 0)) * 60_000;
  return now + Math.max(Number.isFinite(retryMs) ? retryMs : 0, estimatedMs, 60 * 60_000);
}

/** One client per sync, with a request budget shared by every report and pagination call. */
export function createMetaAdsClient(accountId: string, token: string) {
  const accountUrl = `${GRAPH}/${VERSION}/act_${accountId}`;
  const syncTimeout = AbortSignal.timeout(105_000);
  let requests = 0;
  let retryAt = 0;

  async function request<T>(url: URL): Promise<T> {
    if (retryAt) throw new MetaAdsSyncStopped("Meta Ads sync paused to protect the API quota.");
    if (requests >= MAX_REQUESTS_PER_SYNC || syncTimeout.aborted) {
      throw new MetaAdsSyncStopped("Meta Ads sync reached its request or time limit.");
    }
    requests++;

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([syncTimeout, AbortSignal.timeout(20_000)]),
    });
    const body = await response.json().catch(() => null) as (T & GraphError) | null;
    retryAt = cooldownFrom(response, body?.error?.code);
    if (!response.ok || !body || body.error) {
      if (retryAt) throw new MetaAdsSyncStopped("Meta Ads rate limit reached. The last saved reports are available.");
      const message = (body?.error?.message ?? `HTTP ${response.status}`)
        .replaceAll(token, "[redacted]")
        .replace(/https?:\/\/[^\s]+/gi, "[URL redacted]");
      throw new Error(`Meta Ads: ${message}`);
    }
    return body;
  }

  async function insights(params: Record<string, string>) {
    const url = new URL(`${accountUrl}/insights`);
    url.search = new URLSearchParams({ limit: "500", ...params }).toString();
    let next = url;
    const rows: MetaAdsRow[] = [];

    for (let pages = 0; pages < MAX_PAGES_PER_REPORT; pages++) {
      const page = await request<InsightsPage>(next);
      if (!Array.isArray(page.data)) throw new Error("Meta Ads returned an incomplete report.");
      rows.push(...page.data);
      if (!page.paging?.next) return rows;
      next = new URL(page.paging.next);
      if (next.origin !== url.origin || next.pathname !== url.pathname) {
        throw new Error("Meta Ads returned an unexpected pagination URL.");
      }
      next.searchParams.delete("access_token");
    }
    throw new Error("Meta Ads report reached the page limit. The last saved data was kept.");
  }

  return {
    get retryAt() { return retryAt; },
    async account(): Promise<MetaAdsAccount> {
      const url = new URL(accountUrl);
      url.searchParams.set("fields", "name,currency,timezone_name,account_status");
      const account = await request<{ name: string; currency: string; timezone_name: string; account_status: number }>(url);
      return { name: account.name, currency: account.currency, timezone: account.timezone_name, status: account.account_status };
    },
    daily(series: MetaAdsSeries, dates: MetaAdsDates) {
      return insights({
        ...dailyQueries[series],
        time_increment: "1",
        time_range: JSON.stringify({ since: dates.from, until: dates.to }),
      });
    },
    /** A campaign's objective, e.g. OUTCOME_APP_PROMOTION or OUTCOME_TRAFFIC; it never changes once set. */
    async objective(campaignId: string) {
      if (!/^\d+$/.test(campaignId)) throw new Error("Meta Ads: unexpected campaign ID.");
      const url = new URL(`${GRAPH}/${VERSION}/${campaignId}`);
      url.searchParams.set("fields", "objective");
      return (await request<{ objective?: string }>(url)).objective ?? "";
    },
    /** Every campaign's delivery status right now (ACTIVE, PAUSED, ARCHIVED...) and end time, read live. */
    async campaignStatuses() {
      const url = new URL(`${accountUrl}/campaigns`);
      url.search = new URLSearchParams({ fields: "id,effective_status,stop_time", limit: "500" }).toString();
      const page = await request<{ data?: { id: string; effective_status?: string; stop_time?: string }[] }>(url);
      return page.data ?? [];
    },
    /** Every ad set's delivery status right now, like campaignStatuses. */
    async adsetStatuses() {
      const url = new URL(`${accountUrl}/adsets`);
      url.search = new URLSearchParams({ fields: "id,effective_status,end_time", limit: "500" }).toString();
      const page = await request<{ data?: { id: string; effective_status?: string; end_time?: string }[] }>(url);
      return page.data ?? [];
    },
    /** Every ad's delivery status right now, like campaignStatuses. */
    async adStatuses() {
      const url = new URL(`${accountUrl}/ads`);
      url.search = new URLSearchParams({ fields: "id,effective_status", limit: "500" }).toString();
      const page = await request<{ data?: { id: string; effective_status?: string }[] }>(url);
      return page.data ?? [];
    },
    /** Every ad set over the whole range (one row per ad set, with its exact reach), read live. */
    adsetTotals(dates: MetaAdsDates) {
      return insights({ ...dailyQueries.adsetInstalls, time_range: JSON.stringify({ since: dates.from, until: dates.to }) });
    },
    /** Every ad over the whole range (one row per ad) with its installs, read live. */
    adTotals(dates: MetaAdsDates) {
      return insights({ ...dailyQueries.adInstalls, time_range: JSON.stringify({ since: dates.from, until: dates.to }) });
    },
    /** Installs per campaign over the whole range (one row per campaign), read live. */
    campaignInstallTotals(dates: MetaAdsDates) {
      return insights({ ...dailyQueries.campaignInstalls, time_range: JSON.stringify({ since: dates.from, until: dates.to }) });
    },
    exact(ranges: MetaAdsDates[], level: "account" | "campaign") {
      return insights({
        level,
        fields: level === "account"
          ? "date_start,date_stop,reach,frequency,video_avg_time_watched_actions"
          : "date_start,date_stop,campaign_id,reach",
        time_ranges: JSON.stringify(ranges.map(({ from, to }) => ({ since: from, until: to }))),
      });
    },
  };
}
