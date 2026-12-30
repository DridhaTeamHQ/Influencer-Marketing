import { cached, ADS_TTL } from "@/lib/cache";
import { googleAdsMissingEnv, readGoogleCampaignStatuses, readGoogleGroupStatuses, type GoogleGroup } from "@/lib/ads/google-ads";
import { createMetaAdsClient, metaAdsAccountId } from "@/lib/ads/meta-ads-api";
import { metaAdsMissingEnv, readMetaAdsSyncState } from "@/lib/ads/meta-ads-sync";

/**
 * Whether each campaign is running right now, as Meta and Google say: read live from their APIs (a
 * short cache), never typed in. `active`: the platform will spend on it; `label` is what to show;
 * `detail` is the platform's own wording, for the hover text.
 */
export type CampaignState = { active: boolean; label: string; detail?: string };

/** How a state is coloured: running (green), paused or waiting (orange), stopped for good (red). */
export const stateTone = (s: CampaignState) =>
  s.active ? "active" : ["Paused", "Pending", "Scheduled"].includes(s.label) ? "paused" : "stopped";
/** Google numbers campaigns, ad groups and asset groups separately, so its groups' states are kept under this key. */
export const googleGroupStateKey = (kind: GoogleGroup["kind"], id: string) => `${kind}:${id}`;
/** By campaign ID; Meta's also has its ad sets and ads, by their IDs, and Google's its groups, by googleGroupStateKey. */
export type CampaignStates = { meta: Record<string, CampaignState> | null; google: Record<string, CampaignState> | null };

const words = (value: string) => value.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Meta's effective_status: ACTIVE, PAUSED, ARCHIVED, DELETED, IN_PROCESS, WITH_ISSUES; ad sets also CAMPAIGN_PAUSED, ads also ADSET_PAUSED, PENDING_REVIEW, DISAPPROVED... */
function metaState(status: string, stopTime: string | undefined): CampaignState {
  if (status === "ACTIVE" && stopTime && Date.parse(stopTime) < Date.now()) return { active: false, label: "Ended", detail: "Its end date has passed" };
  switch (status) {
    case "ACTIVE":
      return { active: true, label: "Active" };
    case "PAUSED":
      return { active: false, label: "Paused" };
    case "CAMPAIGN_PAUSED":
      return { active: false, label: "Paused", detail: "Its campaign is paused" };
    case "ADSET_PAUSED":
      return { active: false, label: "Paused", detail: "Its ad set is paused" };
    case "PENDING_REVIEW":
      return { active: false, label: "Pending", detail: "Meta is still reviewing it" };
    case "IN_PROCESS":
      return { active: false, label: "Pending", detail: "Meta is still processing a change" };
    case "WITH_ISSUES":
      return { active: false, label: "Has issues", detail: "Meta reports a problem that stops delivery" };
    default:
      return { active: false, label: words(status || "Unknown") };
  }
}

/**
 * Google's status of a campaign, ad group or asset group (ENABLED, PAUSED, REMOVED), and for enabled ones primary_status:
 * ELIGIBLE / LIMITED / LEARNING still run; ENDED, PENDING, NOT_ELIGIBLE... don't.
 */
function googleState(status: string, primary: string, reasons: string[]): CampaignState {
  if (status === "PAUSED") return { active: false, label: "Paused" };
  if (status === "REMOVED") return { active: false, label: "Removed" };
  const detail = reasons.length ? reasons.map(words).join(", ") : undefined;
  switch (primary) {
    case "ELIGIBLE":
    case "":
      return { active: true, label: "Active", detail };
    case "LIMITED":
      return { active: true, label: "Active · Limited", detail };
    case "LEARNING":
      return { active: true, label: "Active · Learning", detail };
    case "ENDED":
      return { active: false, label: "Ended", detail };
    case "PENDING":
      return { active: false, label: "Scheduled", detail };
    default:
      return { active: false, label: words(primary), detail };
  }
}

async function readMetaStates() {
  if (metaAdsMissingEnv().length) return null;
  const accountId = metaAdsAccountId();
  // Don't ask Meta while the sync is waiting out a rate limit.
  if (((await readMetaAdsSyncState(accountId)).retryAt ?? 0) > Date.now()) return null;
  const client = createMetaAdsClient(accountId, process.env.META_ADS_ACCESS_TOKEN!.trim());
  // Without the ad sets' or ads' states, the campaigns still get theirs.
  const [campaigns, adsets, ads] = await Promise.all([
    client.campaignStatuses(),
    client.adsetStatuses().catch(() => []),
    client.adStatuses().catch(() => []),
  ]);
  return Object.fromEntries([
    ...campaigns.map((c) => [c.id, metaState(c.effective_status ?? "", c.stop_time)] as const),
    ...adsets.map((a) => [a.id, metaState(a.effective_status ?? "", a.end_time)] as const),
    ...ads.map((a) => [a.id, metaState(a.effective_status ?? "", undefined)] as const),
  ]);
}

async function readGoogleStates() {
  if (googleAdsMissingEnv().length) return null;
  // Without the groups' states, the campaigns still get theirs.
  const [campaigns, groups] = await Promise.all([readGoogleCampaignStatuses(), readGoogleGroupStatuses().catch(() => [])]);
  return Object.fromEntries([
    ...campaigns.map((c) => [c.id, googleState(c.status, c.primaryStatus, c.reasons)] as const),
    ...groups.map((g) => [googleGroupStateKey(g.kind, g.id), googleState(g.status, g.primaryStatus, g.reasons)] as const),
  ]);
}

/** Both platforms' campaign states; a platform that can't be read gives null (no badges), not an error. */
async function readCampaignStates(): Promise<CampaignStates> {
  const [meta, google] = await Promise.all([readMetaStates().catch(() => null), readGoogleStates().catch(() => null)]);
  return { meta, google };
}

// Cached in Redis; see lib/cache.ts. Fetch now (tag "ads") clears it, so a pause shows right away then.
const STATUS_TTL = Math.min(ADS_TTL, 5 * 60);
export const loadCampaignStates = cached("ads:campaignStates:v4", readCampaignStates, { tags: ["ads"], ttl: STATUS_TTL });
