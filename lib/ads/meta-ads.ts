import { prisma } from "@/lib/prisma";
import { META_ADS_PLATFORM, snapshot } from "@/lib/social/snapshots";
import { rangeDays, type StoreRange } from "@/lib/stores/range";
import { PLAY_UTM_REPORTS, dbDate, isoDay, missingEnv } from "@/lib/stores/shared";
import { influencerStoreUrls } from "@/lib/tracking";

/**
 * Our Meta ad account, read through the Marketing API (Insights) with a System User token.
 *
 * business.facebook.com → Business settings:
 * - Users → System users → Add (role Employee). Assign assets → Ad accounts → ours, with "View performance".
 * - Same system user → Assign assets → Apps → our Meta app. Then Generate new token for that app,
 *   expiry "Never", with the permission ads_read. Paste it into META_ADS_ACCESS_TOKEN.
 * - The ad account ID is the number after "act=" in the Ads Manager URL: META_ADS_ACCOUNT_ID.
 * Reading our own ad account needs no App Review.
 *
 * Meta limits how often an app may call it, so ads are read like the Facebook Page: at most once a
 * day per date range, saved in SocialSnapshot (under META_ADS_PLATFORM), plus "Fetch now" twice a day.
 */

const GRAPH = "https://graph.facebook.com/v26.0";
const ENV = ["META_ADS_ACCOUNT_ID", "META_ADS_ACCESS_TOKEN"];

export const metaAdsMissingEnv = () => missingEnv(ENV);
const accountPath = () => `act_${process.env.META_ADS_ACCOUNT_ID!.trim().replace(/^act_/, "")}`;
const token = () => process.env.META_ADS_ACCESS_TOKEN!.trim();

/** The Graph API answers errors as `{ error: { message } }`. */
async function parse<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(`Meta Ads: ${body.error?.message ?? `HTTP ${res.status}`}`);
  return body as T;
}

function graph<T>(path: string, params: Record<string, string>) {
  const url = new URL(`${GRAPH}/${path}`);
  url.search = new URLSearchParams({ ...params, access_token: token() }).toString();
  return fetch(url, { cache: "no-store" }).then((res) => parse<T>(res));
}

type InsightRow = Partial<Record<string, string>>;
type Page = { data: InsightRow[]; paging?: { next?: string } };

/** Every row of an insights list; Meta sends it in pages. */
async function insights(params: Record<string, string>) {
  let page = await graph<Page>(`${accountPath()}/insights`, { limit: "500", ...params });
  const rows = [...page.data];
  for (let pages = 1; page.paging?.next && pages < 20; pages++) {
    page = await fetch(page.paging.next, { cache: "no-store" }).then((res) => parse<Page>(res));
    rows.push(...page.data);
  }
  return rows;
}

const FIELDS = ["spend", "impressions", "reach", "inline_link_clicks"];
const num = (v: string | undefined) => (v ? Number(v) || 0 : 0);
const timeRange = (from: string, to: string) => JSON.stringify({ since: from, until: to });

/** Spend in the account's currency; reach is people, so it can't be added up across days. */
export type AdTotals = { spend: number; impressions: number; reach: number; linkClicks: number };
export type AdDay = { date: string; spend: number; impressions: number; linkClicks: number };
export type AdCampaign = AdTotals & { id: string; name: string };

export type MetaAdsReport = {
  account: { name: string; currency: string; timezone: string; status: number };
  totals: AdTotals;
  prev: AdTotals;
  daily: AdDay[];
  campaigns: AdCampaign[];
};

const toTotals = (row: InsightRow | undefined): AdTotals => ({
  spend: num(row?.spend),
  impressions: num(row?.impressions),
  reach: num(row?.reach),
  linkClicks: num(row?.inline_link_clicks),
});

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

async function readMetaAds(range: StoreRange): Promise<MetaAdsReport> {
  const current = { time_range: timeRange(range.from, range.to) };
  const [account, total, prevTotal, days, campaigns] = await Promise.all([
    graph<{ name: string; currency: string; timezone_name: string; account_status: number }>(accountPath(), {
      fields: "name,currency,timezone_name,account_status",
    }),
    insights({ ...current, level: "account", fields: FIELDS.join(",") }),
    insights({ time_range: timeRange(range.prevFrom, range.prevTo), level: "account", fields: FIELDS.join(",") }),
    insights({ ...current, level: "account", time_increment: "1", fields: FIELDS.join(",") }),
    insights({ ...current, level: "campaign", fields: ["campaign_id", "campaign_name", ...FIELDS].join(",") }),
  ]);

  const byDay = new Map(days.map((d) => [d.date_start, d]));
  return {
    account: { name: account.name, currency: account.currency, timezone: account.timezone_name, status: account.account_status },
    totals: toTotals(total[0]),
    prev: toTotals(prevTotal[0]),
    daily: rangeDays(range).map((date) => {
      const { spend, impressions, linkClicks } = toTotals(byDay.get(date));
      return { date, spend, impressions, linkClicks };
    }),
    campaigns: campaigns
      .map((c) => ({ id: c.campaign_id ?? "", name: c.campaign_name ?? "(no name)", ...toTotals(c) }))
      .sort((a, b) => b.spend - a.spend),
  };
}

/** Today's saved copy for this range, read from Meta first if there isn't one. */
export const loadMetaAds = (range: StoreRange) =>
  snapshot(META_ADS_PLATFORM, `ads:${range.from}:${range.to}`, () => readMetaAds(range));

// ─── What the ads led to, from our own data ────────────────────────────────

/** The tracked link used in the ads (/r/meta). */
export const META_LINK_CODE = "meta";

export type ResultDay = { date: string; clicks: number; androidClicks: number; iosClicks: number; installs: number | null };

export type MetaResults = {
  /** utm_source the link sends to Google Play, e.g. "meta_ads". */
  playSource: string;
  daily: ResultDay[];
  /** The last day Google Play numbers exist for (upload or Google's report); later days have no installs yet. */
  playThrough: string | null;
};

/** utm_source inside a Play link's `referrer=`, or as its own parameter. */
function playSource(href: string) {
  try {
    const url = new URL(href);
    const referrer = url.searchParams.get("referrer");
    return (referrer && new URLSearchParams(referrer).get("utm_source")) || url.searchParams.get("utm_source") || "";
  } catch {
    return "";
  }
}

/**
 * Clicks on /r/meta (our tracking) and Google Play store listing acquisitions from its utm_source,
 * per day. Days with an uploaded Play Console "by UTM source" CSV use it; other days Google's report.
 * Null when there's no /r/meta link.
 */
export async function getMetaResults(range: StoreRange): Promise<MetaResults | null> {
  const link = await prisma.link.findFirst({
    where: { code: { equals: META_LINK_CODE, mode: "insensitive" } },
    select: { id: true, code: true, influencer: { select: { name: true, platform: true, playStoreUrl: true, appStoreUrl: true } } },
  });
  if (!link) return null;

  const source = playSource(influencerStoreUrls(link.influencer, link.code).android);
  const between = { gte: dbDate(range.from), lte: dbDate(range.to) };
  const csv = { store: "GOOGLE_PLAY", report: PLAY_UTM_REPORTS.source, split: "SOURCE" } as const;
  const listing = { store: "GOOGLE_PLAY", report: "play_store_listing", split: "SOURCE" } as const;
  const isSource = { equals: source, mode: "insensitive" } as const;

  const [clicks, csvDays, listingDays] = await Promise.all([
    prisma.$queryRaw<{ day: Date; clicks: number; android: number; ios: number }[]>`
      SELECT date_trunc('day', "createdAt") AS day,
             count(*)::int AS clicks,
             count(*) FILTER (WHERE device = 'ANDROID')::int AS android,
             count(*) FILTER (WHERE device = 'IOS')::int AS ios
      FROM "Click"
      WHERE "linkId" = ${link.id} AND "isBot" = false
        AND "createdAt" >= ${dbDate(range.from)} AND "createdAt" < ${new Date(dbDate(range.to).getTime() + 86_400_000)}
      GROUP BY 1`,
    prisma.storeStat.findMany({ where: { ...csv, date: between }, distinct: ["date"], select: { date: true } }),
    prisma.storeStat.findMany({ where: { ...listing, date: between }, distinct: ["date"], select: { date: true } }),
  ]);
  const uploaded = csvDays.map((d) => d.date);
  const [fromCsv, fromListing] = await Promise.all([
    prisma.storeStat.groupBy({ by: ["date"], where: { ...csv, date: between, utmSource: isSource }, _sum: { downloads: true } }),
    prisma.storeStat.groupBy({
      by: ["date"],
      where: { ...listing, date: { ...between, notIn: uploaded }, utmSource: isSource },
      _sum: { downloads: true },
    }),
  ]);

  const playDays = new Set([...csvDays, ...listingDays].map((d) => isoDay(d.date)));
  const installs = new Map([...fromCsv, ...fromListing].map((r) => [isoDay(r.date), r._sum.downloads ?? 0]));
  const clicksByDay = new Map(clicks.map((c) => [isoDay(new Date(c.day)), c]));

  return {
    playSource: source,
    playThrough: [...playDays].sort().at(-1) ?? null,
    daily: rangeDays(range).map((date) => {
      const c = clicksByDay.get(date);
      return {
        date,
        clicks: c?.clicks ?? 0,
        androidClicks: c?.android ?? 0,
        iosClicks: c?.ios ?? 0,
        installs: playDays.has(date) ? (installs.get(date) ?? 0) : null,
      };
    }),
  };
}
