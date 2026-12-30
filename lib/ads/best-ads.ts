import { loadMetaInstallSpend, metaInstalls, phonePlatformOf, type PhonePlatform } from "@/lib/ads/overview";
import { createMetaAdsClient, metaAdsAccountId, type MetaAdsRow } from "@/lib/ads/meta-ads-api";
import { metaAdsSyncedAt, readMetaAdsDays, readMetaAdsSyncState } from "@/lib/ads/meta-ads-sync";
import { ADS_TTL, cached } from "@/lib/cache";
import { META_ADS_PLATFORM, snapshot } from "@/lib/social/snapshots";
import type { StoreRange } from "@/lib/stores/range";

/** One Meta ad over the whole range: Meta's own numbers, installs as in "App installs" in Ads Manager. */
export type MetaAd = {
  id: string;
  name: string;
  adSetId: string;
  adSet: string;
  /** The phones it's for, from its campaign's name. */
  phone: PhonePlatform;
  kind: "installs" | "clicks";
  spend: number;
  impressions: number;
  /** Unique people over the whole range; null when Meta couldn't be asked. */
  reach: number | null;
  linkClicks: number;
  installs: number;
};

/** Every ad over the whole range, read from Meta once per range after each sync, then kept. */
const liveTotals = async (accountId: string, range: StoreRange) =>
  snapshot(
    META_ADS_PLATFORM,
    `meta-ad-totals:v3:${range.from}:${range.to}`,
    async () => {
      const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
      if (!token) throw new Error("Meta Ads isn’t connected.");
      if (((await readMetaAdsSyncState(accountId)).retryAt ?? 0) > Date.now()) throw new Error("Meta Ads is cooling down.");
      return createMetaAdsClient(accountId, token).adTotals(range);
    },
    { freshFrom: await metaAdsSyncedAt().catch(() => null) },
  );

/**
 * Numbers come from the saved daily report, so the ads add up to their ad set; reach can't be added
 * up over days, so it is read live. Until the sync has saved the report, everything is the live
 * numbers (like loadMetaAdSets). Most spent first.
 */
async function readMetaAds(range: StoreRange): Promise<MetaAd[]> {
  const accountId = metaAdsAccountId();
  const { coverage } = await readMetaAdsSyncState(accountId);
  // Only when it's as recent as the campaign report it's shown next to.
  const saved = coverage.adInstalls && coverage.adInstalls.to >= (coverage.campaigns?.to ?? "");
  const [{ clickIds }, live, days] = await Promise.all([
    loadMetaInstallSpend(range),
    liveTotals(accountId, range).then(
      ({ data }) => data,
      (e: unknown) => {
        if (!saved) throw e;
        return [] as MetaAdsRow[];
      },
    ),
    saved ? readMetaAdsDays(accountId, "adInstalls", range) : null,
  ]);
  const reach = new Map(live.map((row) => [row.ad_id, row.reach]));
  const ads = new Map<string, MetaAd>();
  for (const row of days ?? live) {
    if (!row.ad_id) continue;
    const peopleReached = reach.get(row.ad_id);
    const ad = ads.get(row.ad_id) ?? {
      id: row.ad_id,
      name: "",
      adSetId: row.adset_id ?? "",
      adSet: "",
      phone: phonePlatformOf(row.campaign_name ?? ""),
      kind: clickIds.includes(row.campaign_id ?? "") ? "clicks" : "installs",
      spend: 0,
      impressions: 0,
      reach: peopleReached == null ? null : Number(peopleReached),
      linkClicks: 0,
      installs: 0,
    };
    // Days come oldest first, so a renamed ad shows its latest name.
    ad.name = row.ad_name ?? (ad.name || "(no name)");
    ad.adSet = row.adset_name ?? ad.adSet;
    ad.spend += Number(row.spend) || 0;
    ad.impressions += Number(row.impressions) || 0;
    ad.linkClicks += Number(row.inline_link_clicks) || 0;
    ad.installs += metaInstalls(row);
    ads.set(row.ad_id, ad);
  }
  return [...ads.values()].filter((a) => a.spend || a.impressions || a.linkClicks || a.installs).sort((a, b) => b.spend - a.spend);
}

// Cached in Redis; see lib/cache.ts.
export const loadBestMetaAds = cached("ads:bestMetaAds:v3", readMetaAds, { tags: ["ads"], ttl: ADS_TTL });

/** The ads inside each ad set, by ad set ID, most spent first. Empty when they can't be read: the ad sets still show. */
export async function loadAdsByAdSet(range: StoreRange) {
  const ads = await loadBestMetaAds(range).catch(() => []);
  return Map.groupBy(ads, (ad) => ad.adSetId);
}
