import { prisma } from "@/lib/prisma";
import { rangeDays, type StoreRange } from "@/lib/stores/range";
import { PLAY_UTM_REPORTS, dbDate, isoDay } from "@/lib/stores/shared";
import { appleCampaignDays } from "@/lib/stores/apple-campaigns";
import { influencerStoreUrls } from "@/lib/tracking";
import { cached, CLICKS_TTL } from "@/lib/cache";

/**
 * What an ad's tracked link led to, from our own data: clicks on /r/<code>, Google Play installs
 * from the utm_source that link sends, and App Store installs from its App Store campaign (`ct`).
 * Used by the Meta Ads and Google Ads pages.
 */

/**
 * Both ad accounts report days in India time, so our clicks are counted in India days too;
 * otherwise each day would be shifted 5½ hours against Meta's spend. India has no DST.
 */
export const ADS_TIME_ZONE = "Asia/Kolkata";
const ADS_UTC_OFFSET = "+05:30";
/** The instant a YYYY-MM-DD day starts in India. */
const indiaMidnight = (day: string) => new Date(`${day}T00:00:00${ADS_UTC_OFFSET}`);

export type ResultDay = {
  date: string;
  clicks: number;
  androidClicks: number;
  iosClicks: number;
  /** Google Play installs; null until Google Play has that day. */
  installs: number | null;
  /**
   * App Store installs (first-time + re-downloads, App Store Connect's "Total Downloads") from the
   * link's App Store campaign; null on days no App Store data covers yet.
   */
  appleInstalls: number | null;
  /** That day's App Store number comes from an uploaded App Store Connect export, so it's exact. */
  appleExact: boolean;
};

export type LinkResults = {
  /** utm_source the link sends to Google Play, e.g. "meta_ads". */
  playSource: string;
  /**
   * utm_campaign the link sends to Google Play, e.g. "meta" (the link's code). Installs are matched on
   * it when there is one, else on `playSource`.
   */
  playCampaign: string;
  daily: ResultDay[];
  /** The last day Google Play numbers exist for (upload or Google's report); later days have no installs yet. */
  playThrough: string | null;
  /** App Store Connect campaign (`ct`) the link's iPhone URL sends, e.g. the influencer's name. */
  appleCampaign: string;
  /**
   * App Store numbers exist for the campaign in these dates: an upload covers a day, or Apple's report
   * named it. Apple's report leaves out campaigns with few installs, so without either it's unknown.
   */
  appleKnown: boolean;
};

/** App Store Connect campaign (`ct`) in an App Store link. */
function appleCampaign(href: string) {
  try {
    return new URL(href).searchParams.get("ct") ?? "";
  } catch {
    return "";
  }
}

/** A UTM value inside a Play link's `referrer=`, or as its own parameter. */
function playUtm(href: string, name: "utm_source" | "utm_campaign") {
  try {
    const url = new URL(href);
    const referrer = url.searchParams.get("referrer");
    return (referrer && new URLSearchParams(referrer).get(name)) || url.searchParams.get(name) || "";
  } catch {
    return "";
  }
}

/**
 * Clicks on /r/<code> (our tracking), Google Play store listing acquisitions from its UTM tags and
 * App Store installs from its campaign, per day. Google Play matches the link's utm_campaign (its own
 * code, which stays the same if the link's utm_source is changed), or utm_source when it sends no
 * campaign; days with an uploaded Play Console CSV for that tag use it, other days Google's report.
 * App Store: days with an uploaded campaign export use it, other days Apple's report. Null when
 * there's no /r/<code> link.
 */
async function readGetLinkResults(code: string, range: StoreRange): Promise<LinkResults | null> {
  const link = await prisma.link.findFirst({
    where: { code: { equals: code, mode: "insensitive" } },
    select: { id: true, code: true, influencer: { select: { name: true, platform: true, playStoreUrl: true, appStoreUrl: true } } },
  });
  if (!link) return null;

  const urls = influencerStoreUrls(link.influencer, link.code);
  const source = playUtm(urls.android, "utm_source");
  const playCampaign = playUtm(urls.android, "utm_campaign");
  const campaign = appleCampaign(urls.ios);
  const between = { gte: dbDate(range.from), lte: dbDate(range.to) };
  const csv = {
    store: "GOOGLE_PLAY",
    report: playCampaign ? PLAY_UTM_REPORTS.campaign : PLAY_UTM_REPORTS.source,
    split: "SOURCE",
  } as const;
  const listing = { store: "GOOGLE_PLAY", report: "play_store_listing", split: "SOURCE" } as const;
  const ours = playCampaign
    ? { utmCampaign: { equals: playCampaign, mode: "insensitive" as const } }
    : { utmSource: { equals: source, mode: "insensitive" as const } };

  const [clicks, csvDays, listingDays, apple] = await Promise.all([
    prisma.$queryRaw<{ day: Date; clicks: number; android: number; ios: number }[]>`
      SELECT date_trunc('day', ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${ADS_TIME_ZONE}) AS day,
             count(*)::int AS clicks,
             count(*) FILTER (WHERE device = 'ANDROID')::int AS android,
             count(*) FILTER (WHERE device = 'IOS')::int AS ios
      FROM "Click"
      WHERE "linkId" = ${link.id} AND "isBot" = false
        AND "createdAt" >= ${indiaMidnight(range.from)} AND "createdAt" < ${new Date(indiaMidnight(range.to).getTime() + 86_400_000)}
      GROUP BY 1`,
    prisma.storeStat.findMany({ where: { ...csv, date: between }, distinct: ["date"], select: { date: true } }),
    prisma.storeStat.findMany({ where: { ...listing, date: between }, distinct: ["date"], select: { date: true } }),
    appleCampaignDays(campaign, range.from, range.to),
  ]);
  const uploaded = csvDays.map((d) => d.date);
  const [fromCsv, fromListing] = await Promise.all([
    prisma.storeStat.groupBy({ by: ["date"], where: { ...csv, date: between, ...ours }, _sum: { downloads: true } }),
    prisma.storeStat.groupBy({
      by: ["date"],
      where: { ...listing, date: { ...between, notIn: uploaded }, ...ours },
      _sum: { downloads: true },
    }),
  ]);

  const playDays = new Set([...csvDays, ...listingDays].map((d) => isoDay(d.date)));
  const installs = new Map([...fromCsv, ...fromListing].map((r) => [isoDay(r.date), r._sum.downloads ?? 0]));
  const clicksByDay = new Map(clicks.map((c) => [isoDay(new Date(c.day)), c]));

  return {
    playSource: source,
    playCampaign,
    playThrough: [...playDays].sort().at(-1) ?? null,
    appleCampaign: campaign,
    appleKnown: apple.known,
    daily: rangeDays(range).map((date) => {
      const c = clicksByDay.get(date);
      const a = apple.days.get(date);
      return {
        date,
        clicks: c?.clicks ?? 0,
        androidClicks: c?.android ?? 0,
        iosClicks: c?.ios ?? 0,
        installs: playDays.has(date) ? (installs.get(date) ?? 0) : null,
        appleInstalls: a?.installs ?? null,
        appleExact: a?.exact ?? false,
      };
    }),
  };
}

// Cached in Redis; see lib/cache.ts.
export const getLinkResults = cached("link-results:getLinkResults", readGetLinkResults, { tags: ["clicks", "stores", "links"], ttl: CLICKS_TTL });
