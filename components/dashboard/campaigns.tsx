import { CampaignsCard } from "@/components/ads/campaigns-card";
import { loadAdsByAdSet } from "@/lib/ads/best-ads";
import { loadCampaignStates } from "@/lib/ads/campaign-status";
import type { AdsOverviewData } from "@/lib/ads/overview";
import type { StoreRange } from "@/lib/stores/range";

/** The Ads Overview's install campaigns, on the Dashboard's dates. `range`: the dates `ads` was read for. */
export async function CampaignsSection({ ads, range }: { ads: Promise<AdsOverviewData>; range: StoreRange }) {
  const [o, states, metaAds] = await Promise.all([ads, loadCampaignStates(), loadAdsByAdSet(range)]);
  return <CampaignsCard o={o} view="installs" states={states} metaAds={metaAds} />;
}
