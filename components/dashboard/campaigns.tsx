import { loadGoogleAppAds } from "@/lib/ads/google-ads";
import { dailySnapshot } from "@/lib/dashboard/snapshot";
import { CampaignsCard } from "@/components/ads/campaigns-card";
import { loadAdsByAdSet } from "@/lib/ads/best-ads";
import { loadCampaignStates } from "@/lib/ads/campaign-status";
import type { AdsOverviewData } from "@/lib/ads/overview";
import type { StoreRange } from "@/lib/stores/range";

/** The Ads Overview's install campaigns, on the Dashboard's dates. `range`: the dates `ads` was read for. */
export async function CampaignsSection({ ads, range, today }: { today: string; ads: Promise<AdsOverviewData>; range: StoreRange }) {
  const [o, states, metaAds, googleAds] = await Promise.all([
    ads, dailySnapshot(today, "campaign-states", loadCampaignStates),
    dailySnapshot(today, `ad-sets:${range.from}:${range.to}`, () => loadAdsByAdSet(range)),
    dailySnapshot(today, `google-app-ads:${range.from}:${range.to}`, () => loadGoogleAppAds(range)).catch(() => null),
  ]);
  return <CampaignsCard o={o} view="installs" states={states} metaAds={metaAds} googleAds={googleAds} />;
}
