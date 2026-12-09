import { prisma } from "@/lib/prisma";
import { rangeDays, type StoreRange } from "@/lib/stores/range";
import { PLAY_UTM_REPORTS, dbDate, isoDay } from "@/lib/stores/shared";
import { influencerStoreUrls } from "@/lib/tracking";
import { cached, CLICKS_TTL } from "@/lib/cache";

/**
 * What an ad's tracked link led to, from our own data: clicks on /r/<code> and Google Play installs
 * from the utm_source that link sends. Used by the Meta Ads and Google Ads pages.
 */

/**
 * Both ad accounts report days in India time, so our clicks are counted in India days too;
 * otherwise each day would be shifted 5½ hours against Meta's spend. India has no DST.
 */
export const ADS_TIME_ZONE = "Asia/Kolkata";
const ADS_UTC_OFFSET = "+05:30";
/** The instant a YYYY-MM-DD day starts in India. */
const indiaMidnight = (day: string) => new Date(`${day}T00:00:00${ADS_UTC_OFFSET}`);

export type ResultDay = { date: string; clicks: number; androidClicks: number; iosClicks: number; installs: number | null };

export type LinkResults = {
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
 * Clicks on /r/<code> (our tracking) and Google Play store listing acquisitions from its utm_source,
 * per day. Days with an uploaded Play Console "by UTM source" CSV use it; other days Google's report.
 * Null when there's no /r/<code> link.
 */
async function readGetLinkResults(code: string, range: StoreRange): Promise<LinkResults | null> {
  const link = await prisma.link.findFirst({
    where: { code: { equals: code, mode: "insensitive" } },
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

// Cached in Redis; see lib/cache.ts.
export const getLinkResults = cached("link-results:getLinkResults", readGetLinkResults, { tags: ["clicks", "stores", "links"], ttl: CLICKS_TTL });
