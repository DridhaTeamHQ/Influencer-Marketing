import { GOOGLE_LINK_CODE } from "@/lib/ads/google-ads";
import { META_LINK_CODE } from "@/lib/ads/meta-ads";
import {
  getDailyClicks,
  getLeaderboard,
  getSignupSummary,
  getSummary,
  getTopValues,
  type LeaderboardRow,
} from "@/lib/analytics";
import { prisma } from "@/lib/prisma";
import { getCampaignDownloads, influencerCampaigns, type StoreDownloads } from "@/lib/stores/influencer-downloads";
import type { StoreRange } from "@/lib/stores/range";
import { isoDay } from "@/lib/stores/shared";

const TOP_INFLUENCERS = 10;
/** Enough to hold every link, so clicks can be split into influencers and our own ads. */
const ALL_LINKS = 1000;
/** The tracking links our own ads open (see lib/ads); the Google Ads link in use is /r/google_ads. */
const AD_LINK_CODES: string[] = [META_LINK_CODE, GOOGLE_LINK_CODE, "google_ads"];

/** A link's clicks in the period, and its store downloads of all time. */
export type LinkRow = LeaderboardRow & { downloads: StoreDownloads | null };

/** Everything the Dashboard shows about our tracking links. */
export async function getLinksSummary({ from, to, prevFrom }: StoreRange) {
  const range = { from, to };
  const [summary, signups, daily, countries, sources, ranking, adLinks, campaignDownloads, firstClick] = await Promise.all([
    getSummary(range),
    getSignupSummary(range),
    getDailyClicks(range),
    getTopValues("country", range),
    getTopValues("referrer", range),
    getLeaderboard(range, ALL_LINKS),
    prisma.influencer.findMany({ where: { link: { code: { in: AD_LINK_CODES } } }, select: { id: true } }),
    getCampaignDownloads(),
    prisma.click.findFirst({ where: { isBot: false }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  const first = firstClick && isoDay(firstClick.createdAt);

  // Our ads' links are saved as influencers too, but they aren't people to rank: they get rows of their own.
  const adIds = new Set(adLinks.map((i) => i.id));
  const ads = ranking.filter((r) => adIds.has(r.id));
  const influencers = ranking.filter((r) => !adIds.has(r.id)).slice(0, TOP_INFLUENCERS);

  // Store downloads, matched by the campaign on each one's Play / App Store links.
  const info = await prisma.influencer.findMany({
    where: { id: { in: [...influencers, ...ads].map((r) => r.id) } },
    select: { id: true, name: true, platform: true, playStoreUrl: true, appStoreUrl: true, link: { select: { code: true } } },
  });
  const downloads = new Map(
    info.map((i) => [i.id, i.link ? campaignDownloads.forInfluencer(influencerCampaigns(i, i.link.code)) : null]),
  );
  const withDownloads = (rows: LeaderboardRow[]): LinkRow[] => rows.map((r) => ({ ...r, downloads: downloads.get(r.id) ?? null }));

  const adClicks = ads.reduce((sum, r) => sum + r.clicks, 0);
  return {
    summary,
    signups,
    /** Oldest first, from the first click ever: there is nothing before it. */
    daily: daily.filter((d) => first !== null && d.date >= first),
    /** False when our clicks start partway through the period before: that isn't one to compare with. */
    comparable: first !== null && first <= prevFrom,
    /** Clicks so far today; null when the dates end before today. */
    today: to >= isoDay(new Date()) ? summary.clicksToday : null,
    countries,
    sources,
    influencers: withDownloads(influencers),
    ads: withDownloads(ads),
    adClicks,
    /** Clicks on every link that isn't one of our ads'. */
    influencerClicks: summary.clicks - adClicks,
  };
}

export type LinksSummary = Awaited<ReturnType<typeof getLinksSummary>>;
