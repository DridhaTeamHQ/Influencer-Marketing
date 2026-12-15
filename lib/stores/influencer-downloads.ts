import { prisma } from "@/lib/prisma";
import { PLAY_UTM_REPORTS } from "@/lib/stores/shared";
import { appleCampaignRows } from "@/lib/stores/apple-campaigns";
import { influencerStoreUrls } from "@/lib/tracking";
import { cached, STORE_TTL } from "@/lib/cache";

/**
 * Store downloads per influencer, matched by the campaign their store links carry:
 * - Google Play: utm_campaign in the install referrer (the link code, or the influencer's own Play link).
 * - App Store: the campaign name `ct` (the influencer's name, or their own App Store link).
 *
 * Both stores' reports only name a campaign once it has enough installs. Google adds the small ones
 * to an "Other" row and Apple leaves them out for privacy, so an influencer with clicks but no named
 * campaign is "low volume", not zero. Days covered by an uploaded Play Console "by UTM campaign" CSV
 * name every campaign, so they use that instead of Google's report.
 */

/** Google Play's row for campaigns too small to show by name (untagged installs have no campaign instead). */
const PLAY_POOLED = new Set(["other"]);

const PLAY_SOURCE = { store: "GOOGLE_PLAY", report: "play_store_listing", split: "SOURCE" } as const;
const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** utm_campaign from a Play link: inside `referrer=` (the usual way) or as its own parameter. */
function playCampaign(href: string) {
  try {
    const url = new URL(href);
    const referrer = url.searchParams.get("referrer");
    return norm((referrer && new URLSearchParams(referrer).get("utm_campaign")) || url.searchParams.get("utm_campaign"));
  } catch {
    return "";
  }
}

function appleCampaign(href: string) {
  try {
    return norm(new URL(href).searchParams.get("ct"));
  } catch {
    return "";
  }
}

export type InfluencerCampaigns = { play: string; apple: string };

export function influencerCampaigns(
  influencer: { name: string; platform: string; playStoreUrl?: string | null; appStoreUrl?: string | null },
  linkCode: string,
): InfluencerCampaigns {
  const urls = influencerStoreUrls(influencer, linkCode);
  return { play: playCampaign(urls.android), apple: appleCampaign(urls.ios) };
}

export type StoreDownloads = {
  play: number;
  apple: number;
  total: number;
  /** The stores named this influencer's campaign at least once. */
  found: boolean;
  playFound: boolean;
  appleFound: boolean;
};

export type CampaignDownloads = {
  forInfluencer: (c: InfluencerCampaigns) => StoreDownloads;
  /** Downloads Google Play put under "Other": small campaigns added together. */
  playPooled: number;
};

/** Play Console's "by UTM campaign" CSV uploads, which name every campaign Google's report puts in "Other". */
const PLAY_CSV_SOURCE = { store: "GOOGLE_PLAY", report: PLAY_UTM_REPORTS.campaign, split: "SOURCE" } as const;

/** Plain data only, so it survives the JSON round trip through the Redis cache. */
type CampaignDownloadMaps = { playMap: Map<string, number>; appleMap: Map<string, number> };

/** All-time downloads per store campaign, read once and matched per influencer. */
async function readCampaignDownloadMaps(): Promise<CampaignDownloadMaps> {
  // Days with an uploaded CSV take Play's numbers from it; every other day from Google's report.
  const csvDays = (
    await prisma.storeStat.findMany({ where: PLAY_CSV_SOURCE, distinct: ["date"], select: { date: true } })
  ).map((r) => r.date);
  const [[playCsv, playReport], apple] = await Promise.all([
    Promise.all(
      [PLAY_CSV_SOURCE, { ...PLAY_SOURCE, date: { notIn: csvDays } }].map((where) =>
        prisma.storeStat.groupBy({ by: ["utmCampaign"], where, _sum: { downloads: true } }),
      ),
    ),
    appleCampaignRows().then((rows) => rows.map((r) => ({ utmCampaign: r.campaign, _sum: { downloads: r.downloads } }))),
  ]);
  const play = [...playCsv!, ...playReport!];
  const toMap = (rows: { utmCampaign: string; _sum: { downloads: number | null } }[]) => {
    const map = new Map<string, number>();
    for (const r of rows) map.set(norm(r.utmCampaign), (map.get(norm(r.utmCampaign)) ?? 0) + (r._sum.downloads ?? 0));
    return map;
  };
  return { playMap: toMap(play), appleMap: toMap(apple) };
}

// Cached in Redis; see lib/cache.ts. Functions can't be cached, so forInfluencer is added after reading.
const getCampaignDownloadMaps = cached("campaign-downloads:maps", readCampaignDownloadMaps, { tags: ["stores", "links"], ttl: STORE_TTL });

export async function getCampaignDownloads(): Promise<CampaignDownloads> {
  const { playMap, appleMap } = await getCampaignDownloadMaps();
  let playPooled = 0;
  for (const [name, n] of playMap) if (PLAY_POOLED.has(name)) playPooled += n;

  return {
    playPooled,
    forInfluencer: ({ play: p, apple: a }) => {
      const playN = p && !PLAY_POOLED.has(p) ? playMap.get(p) : undefined;
      const appleN = a ? appleMap.get(a) : undefined;
      return {
        play: playN ?? 0,
        apple: appleN ?? 0,
        total: (playN ?? 0) + (appleN ?? 0),
        found: playN !== undefined || appleN !== undefined,
        playFound: playN !== undefined,
        appleFound: appleN !== undefined,
      };
    },
  };
}
