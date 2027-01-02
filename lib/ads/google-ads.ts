import { getLinkResults } from "@/lib/ads/link-results";
import { GOOGLE_ADS_PLATFORM, snapshot } from "@/lib/social/snapshots";
import { rangeDays, type StoreRange } from "@/lib/stores/range";
import { missingEnv } from "@/lib/stores/shared";
import { cached, ADS_TTL } from "@/lib/cache";
import { metaAdsSyncedAt } from "@/lib/ads/meta-ads-sync";

/**
 * Our Google Ads account, read through the Google Ads API (REST, GAQL queries), read-only.
 *
 * Since Sept 9, 2026 there are no developer tokens: API access belongs to the Google Cloud project
 * that owns the OAuth client. We use the same OAuth client as the YouTube page
 * (GOOGLE_OAUTH_CLIENT_ID / _SECRET), so in that Cloud project:
 * - APIs & Services → enable "Google Ads API". That gives Test access (test accounts only).
 * - console.cloud.google.com/google/ads-apis/overview → Upgrade access level → Apply for Explorer.
 *   Explorer reads real accounts, 2,880 operations a day; one read of a date range is 17.
 * - A refresh token for a Google login that can see the ad account, with the scope
 *   https://www.googleapis.com/auth/adwords (made once in the OAuth Playground): GOOGLE_ADS_REFRESH_TOKEN.
 * - GOOGLE_ADS_CUSTOMER_ID: the ad account's ID (123-456-7890, top right in Google Ads).
 *   GOOGLE_ADS_LOGIN_CUSTOMER_ID: the manager account's ID, only when the login reaches the ad
 *   account through a manager account.
 *
 * Saved in SocialSnapshot like Meta Ads, and re-read only when Meta Ads syncs (daily, or Fetch now,
 * which syncs both), so the two platforms always show numbers up to the same moment.
 */

const API = "https://googleads.googleapis.com/v26";
const SCOPE = "https://www.googleapis.com/auth/adwords";
const ENV = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN", "GOOGLE_ADS_CUSTOMER_ID"];

export const googleAdsMissingEnv = () => missingEnv(ENV);
export const GOOGLE_ADS_SCOPE = SCOPE;

const env = (name: string) => process.env[name]?.trim() ?? "";
const digits = (id: string) => id.replace(/\D/g, "");

/** A short-lived access token from the saved refresh token. */
async function accessToken() {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: env("GOOGLE_OAUTH_CLIENT_ID"),
      client_secret: env("GOOGLE_OAUTH_CLIENT_SECRET"),
      refresh_token: env("GOOGLE_ADS_REFRESH_TOKEN"),
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    const reason = body.error_description ?? body.error ?? `HTTP ${res.status}`;
    const hint =
      body.error === "invalid_grant"
        ? " Make a new GOOGLE_ADS_REFRESH_TOKEN (tokens stop working after 7 days while the OAuth consent screen is in “Testing”)."
        : "";
    throw new Error(`Google sign-in: ${reason}.${hint}`);
  }
  return body.access_token as string;
}

type ApiError = {
  error?: {
    message?: string;
    details?: { errors?: { message?: string; errorCode?: Record<string, string> }[] }[];
  };
};

/** Google Ads explains a failure in error.details[].errors[]; the outer message is often just "invalid argument". */
function errorText(body: ApiError, status: number) {
  const first = body.error?.details?.flatMap((d) => d.errors ?? [])[0];
  const code = first?.errorCode ? Object.values(first.errorCode)[0] : undefined;
  const hint =
    code === "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"
      ? " Apply for Explorer access for the Cloud project (Google Ads API overview → Upgrade access level)."
      : "";
  return `${first?.message ?? body.error?.message ?? `HTTP ${status}`}${code ? ` (${code})` : ""}${hint}`;
}

type Row = {
  customer?: { descriptiveName?: string; currencyCode?: string; timeZone?: string; status?: string };
  campaign?: {
    id?: string;
    name?: string;
    status?: string;
    advertisingChannelType?: string;
    primaryStatus?: string;
    primaryStatusReasons?: string[];
  };
  conversionAction?: { resourceName?: string; type?: string };
  assetGroup?: { id?: string; name?: string; status?: string; primaryStatus?: string; primaryStatusReasons?: string[] };
  adGroup?: { id?: string; name?: string; status?: string; primaryStatus?: string; primaryStatusReasons?: string[] };
  adGroupAd?: { ad?: { id?: string; name?: string } };
  asset?: {
    imageAsset?: { fullSize?: { url?: string } };
    id?: string;
    type?: string;
    name?: string;
    textAsset?: { text?: string };
    youtubeVideoAsset?: { youtubeVideoId?: string; youtubeVideoTitle?: string };
  };
  adGroupAdAssetView?: {
    fieldType?: string;
    enabled?: boolean;
    policySummary?: { approvalStatus?: string; policyTopicEntries?: { type?: string; topic?: string }[] };
  };
  geoTargetConstant?: { id?: string; name?: string; canonicalName?: string };
  segments?: {
    date?: string;
    conversionAction?: string;
    conversionActionName?: string;
    conversionActionCategory?: string;
    adNetworkType?: string;
    geoTargetCity?: string;
  };
  metrics?: Partial<Record<"costMicros" | "impressions" | "clicks" | "conversions" | "conversionsValue" | "allConversions" | "biddableAppInstallConversions", string | number>>;
};

/** Every row of a GAQL query; Google sends up to 10,000 rows a page. */
async function search(token: string, query: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const login = digits(env("GOOGLE_ADS_LOGIN_CUSTOMER_ID"));
  if (login) headers["login-customer-id"] = login;
  const url = `${API}/customers/${digits(env("GOOGLE_ADS_CUSTOMER_ID"))}/googleAds:search`;

  const rows: Row[] = [];
  let pageToken: string | undefined;
  for (let pages = 0; pages < 20; pages++) {
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ query, pageToken }), cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Google Ads: ${errorText(body, res.status)}`);
    rows.push(...((body.results as Row[] | undefined) ?? []));
    pageToken = body.nextPageToken;
    if (!pageToken) break;
  }
  return rows;
}

/** int64 metrics come as strings, doubles as numbers. */
const num = (v: string | number | undefined) => (v === undefined ? 0 : Number(v) || 0);

/**
 * Installs as Google Ads shows them in its "Installs" column: biddable_app_install_conversions.
 * Not all_conversions: that also counts Play installs Google loosely ties to non-app campaigns
 * (Performance Max "Clicks" ads), which Google itself doesn't show as installs, and those people
 * already reach us through the tracked /r/google link. Google won't give that metric for locations
 * or for ad groups and asset groups; there we read conversions, which for installs is the same number.
 */
const INSTALLS = "metrics.biddable_app_install_conversions";
const INSTALLS_BY_PLACE = "metrics.conversions";
const installsIn = (m: Row["metrics"]) => num(m?.biddableAppInstallConversions ?? m?.conversions);

const METRICS = "metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value";
const during = (from: string, to: string) => `segments.date BETWEEN '${from}' AND '${to}'`;

/** Cost in the account's currency (Google sends millionths). */
export type GoogleTotals = { cost: number; impressions: number; clicks: number; conversions: number; conversionsValue: number };
export type GoogleDay = GoogleTotals & {
  date: string;
  /** Installs of our app, as in the Installs column of Google Ads (see INSTALLS). */
  installs: number;
  /** The part from App campaigns, which open Google Play directly instead of a tracked link. */
  appCampaignInstalls: number;
  /** Spend on App campaigns that day: the install campaigns. The rest (Search, PMax...) buys clicks. */
  appCost: number;
};
/** `installs`: as in GoogleDay, for this campaign. */
export type GoogleCampaign = GoogleTotals & { id: string; name: string; status: string; channel: string; installs: number };
export type GoogleConversionAction = {
  name: string;
  category: string;
  /** Installs of our own app (not Google's "installs of all other apps" action). */
  appInstall: boolean;
  conversions: number;
  allConversions: number;
};

/** One row of a breakdown (network, city, asset group): Google's numbers, installs as in GoogleDay. */
export type GoogleBreakdown = { key: string; name: string; status: string; cost: number; impressions: number; clicks: number; installs: number };

/** A group inside a campaign: an ad group, or for Performance Max an asset group. `key` is its ID. */
export type GoogleGroup = GoogleBreakdown & { campaignId: string; kind: "adGroup" | "assetGroup" };

export type GoogleAdsReport = {
  account: { name: string; currency: string; timezone: string; status: string };
  totals: GoogleTotals;
  prev: GoogleTotals;
  daily: GoogleDay[];
  campaigns: GoogleCampaign[];
  /** Conversions per conversion action (installs, sign-ups...), most first. */
  actions: GoogleConversionAction[];
  /** Installs of our app Google credits to its ads in these dates; see GoogleDay. */
  installs: { total: number; appCampaigns: number };
  /** Where the ads ran (YouTube, Display, Search...), most spent first. */
  networks: GoogleBreakdown[];
  /** Where the people were (Google's matched locations), most spent first. */
  cities: GoogleBreakdown[];
  /** Performance Max / Demand Gen asset groups, most spent first. */
  assetGroups: GoogleGroup[];
  /** Ad groups (App, Search, Display campaigns...), most spent first. */
  adGroups: GoogleGroup[];
};

const ZERO: GoogleTotals = { cost: 0, impressions: 0, clicks: 0, conversions: 0, conversionsValue: 0 };

const toTotals = (m: Row["metrics"]): GoogleTotals => ({
  cost: num(m?.costMicros) / 1_000_000,
  impressions: num(m?.impressions),
  clicks: num(m?.clicks),
  conversions: num(m?.conversions),
  conversionsValue: num(m?.conversionsValue),
});

/** Adds rows up; a query without segments.date already returns one row, but a few accounts split it. */
const sum = (rows: Row[]) =>
  rows.map((r) => toTotals(r.metrics)).reduce((a, b) => {
    const out = { ...a };
    for (const k of Object.keys(out) as (keyof GoogleTotals)[]) out[k] += b[k];
    return out;
  }, ZERO);

/** Every campaign's status right now, read live: campaign.status, and primary_status for enabled ones. */
export async function readGoogleCampaignStatuses() {
  const rows = await search(
    await accessToken(),
    "SELECT campaign.id, campaign.status, campaign.primary_status, campaign.primary_status_reasons FROM campaign",
  );
  return rows.map(({ campaign: c }) => ({
    id: c?.id ?? "",
    status: c?.status ?? "",
    primaryStatus: c?.primaryStatus ?? "",
    reasons: c?.primaryStatusReasons ?? [],
  }));
}

/** Every ad group's and asset group's status right now, like readGoogleCampaignStatuses. */
export async function readGoogleGroupStatuses() {
  const token = await accessToken();
  const [adGroups, assetGroups] = await Promise.all([
    search(token, "SELECT ad_group.id, ad_group.status, ad_group.primary_status, ad_group.primary_status_reasons FROM ad_group"),
    search(token, "SELECT asset_group.id, asset_group.status, asset_group.primary_status, asset_group.primary_status_reasons FROM asset_group"),
  ]);
  const toStatus = (kind: GoogleGroup["kind"], g: Row["adGroup"]) => ({
    kind,
    id: g?.id ?? "",
    status: g?.status ?? "",
    primaryStatus: g?.primaryStatus ?? "",
    reasons: g?.primaryStatusReasons ?? [],
  });
  return [...adGroups.map((r) => toStatus("adGroup", r.adGroup)), ...assetGroups.map((r) => toStatus("assetGroup", r.assetGroup))];
}

/** Google's customer.status. Anything but ENABLED is shown on the page. */
export const CUSTOMER_STATUS: Record<string, string> = {
  ENABLED: "Active",
  CANCELED: "Canceled",
  SUSPENDED: "Suspended",
  CLOSED: "Closed",
};

/** advertising_channel_type in plain words. App campaigns are MULTI_CHANNEL. */
export const CHANNEL_LABELS: Record<string, string> = {
  SEARCH: "Search",
  DISPLAY: "Display",
  SHOPPING: "Shopping",
  VIDEO: "Video (YouTube)",
  MULTI_CHANNEL: "App",
  PERFORMANCE_MAX: "Performance Max",
  DEMAND_GEN: "Demand Gen",
  SMART: "Smart",
  LOCAL: "Local",
  LOCAL_SERVICES: "Local services",
  HOTEL: "Hotel",
  TRAVEL: "Travel",
};

/** conversion_action_category for app installs. */
export const INSTALL_CATEGORY = "DOWNLOAD";
/** A built-in DOWNLOAD action that counts installs of other people's apps, not ours. */
const OTHER_APPS_TYPE = "ANDROID_INSTALLS_ALL_OTHER_APPS";
/** advertising_channel_type of App campaigns: they send people straight to the store. */
export const APP_CHANNEL = "MULTI_CHANNEL";

/** segments.ad_network_type in plain words. */
export const NETWORK_LABELS: Record<string, string> = {
  YOUTUBE: "YouTube",
  CONTENT: "Display (websites and apps)",
  SEARCH: "Google Search",
  SEARCH_PARTNERS: "Search partners",
  DISCOVER: "Discover (Gmail, feeds)",
  GOOGLE_TV: "Google TV",
  MAPS: "Google Maps",
  MIXED: "Across networks",
};

/** "Gurugram,Gurugram,Haryana,India" → "Gurugram, Haryana"; "Delhi,Delhi,India" → "Delhi". */
function cityName(c: Row["geoTargetConstant"]) {
  const parts = (c?.canonicalName ?? "").split(",");
  const name = c?.name || parts[0];
  const region = parts.length > 2 ? parts.at(-2) : undefined;
  return region && region !== name ? `${name}, ${region}` : name;
}

/**
 * Google's numbers per key (network, city, ad group, asset group), from a metrics query and a query of
 * install conversions split the same way (Google can't give cost and conversion actions together).
 */
function breakdown(metricRows: Row[], installRows: Row[], keyOf: (row: Row) => string | undefined, isInstall: (row: Row) => boolean) {
  const out = new Map<string, { key: string; cost: number; impressions: number; clicks: number; installs: number }>();
  const entry = (key: string) => {
    const found = out.get(key) ?? { key, cost: 0, impressions: 0, clicks: 0, installs: 0 };
    out.set(key, found);
    return found;
  };
  for (const row of metricRows) {
    const e = entry(keyOf(row) ?? "");
    e.cost += num(row.metrics?.costMicros) / 1_000_000;
    e.impressions += num(row.metrics?.impressions);
    e.clicks += num(row.metrics?.clicks);
  }
  for (const row of installRows) {
    if (isInstall(row)) entry(keyOf(row) ?? "").installs += installsIn(row.metrics);
  }
  return [...out.values()]
    .filter((e) => e.cost || e.impressions || e.clicks || e.installs)
    .sort((a, b) => b.cost - a.cost || b.installs - a.installs);
}


async function readGoogleAds(range: StoreRange): Promise<GoogleAdsReport> {
  const token = await accessToken();
  const now = during(range.from, range.to);
  const installsOnly = (metric: string) => `segments.conversion_action, segments.conversion_action_category, ${metric}`;
  const onlyDownloads = `${now} AND segments.conversion_action_category = '${INSTALL_CATEGORY}'`;
  const [
    customer, total, prevTotal, days, campaigns, actions, actionTypes, installRows,
    networkRows, networkInstalls, cityRows, cityInstalls, assetGroupRows, assetGroupInstalls, adGroupRows, adGroupInstalls, channelDays,
  ] = await Promise.all([
    search(token, "SELECT customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status FROM customer"),
    search(token, `SELECT ${METRICS} FROM customer WHERE ${now}`),
    search(token, `SELECT ${METRICS} FROM customer WHERE ${during(range.prevFrom, range.prevTo)}`),
    search(token, `SELECT segments.date, ${METRICS} FROM customer WHERE ${now}`),
    search(
      token,
      `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, ${METRICS} FROM campaign WHERE ${now}`,
    ),
    search(
      token,
      `SELECT segments.conversion_action, segments.conversion_action_name, segments.conversion_action_category, metrics.conversions, metrics.all_conversions FROM customer WHERE ${now}`,
    ),
    search(token, "SELECT conversion_action.resource_name, conversion_action.type FROM conversion_action"),
    search(
      token,
      `SELECT segments.date, segments.conversion_action, segments.conversion_action_category, campaign.id, campaign.advertising_channel_type, ${INSTALLS} FROM campaign WHERE ${now} AND segments.conversion_action_category = '${INSTALL_CATEGORY}'`,
    ),
    search(token, `SELECT segments.ad_network_type, metrics.cost_micros, metrics.impressions, metrics.clicks FROM campaign WHERE ${now}`),
    search(token, `SELECT segments.ad_network_type, ${installsOnly(INSTALLS)} FROM campaign WHERE ${onlyDownloads}`),
    search(token, `SELECT segments.geo_target_city, metrics.cost_micros, metrics.impressions, metrics.clicks FROM geographic_view WHERE ${now}`),
    search(token, `SELECT segments.geo_target_city, ${installsOnly(INSTALLS_BY_PLACE)} FROM geographic_view WHERE ${onlyDownloads}`),
    search(
      token,
      `SELECT campaign.id, asset_group.id, asset_group.name, asset_group.status, metrics.cost_micros, metrics.impressions, metrics.clicks FROM asset_group WHERE ${now}`,
    ),
    search(token, `SELECT asset_group.id, ${installsOnly(INSTALLS_BY_PLACE)} FROM asset_group WHERE ${onlyDownloads}`),
    search(
      token,
      `SELECT campaign.id, ad_group.id, ad_group.name, ad_group.status, metrics.cost_micros, metrics.impressions, metrics.clicks FROM ad_group WHERE ${now}`,
    ),
    search(token, `SELECT ad_group.id, ${installsOnly(INSTALLS_BY_PLACE)} FROM ad_group WHERE ${onlyDownloads}`),
    search(token, `SELECT segments.date, campaign.advertising_channel_type, metrics.cost_micros FROM campaign WHERE ${now}`),
  ]);
  const appCostByDay = new Map<string, number>();
  for (const row of channelDays) {
    const date = row.segments?.date;
    if (date && row.campaign?.advertisingChannelType === APP_CHANNEL) {
      appCostByDay.set(date, (appCostByDay.get(date) ?? 0) + num(row.metrics?.costMicros) / 1_000_000);
    }
  }

  // Installs of our app: DOWNLOAD actions, except Google's built-in one for other apps.
  const typeOf = new Map(actionTypes.map((r) => [r.conversionAction?.resourceName, r.conversionAction?.type]));
  const isOurInstall = (r: Row) =>
    r.segments?.conversionActionCategory === INSTALL_CATEGORY && typeOf.get(r.segments?.conversionAction) !== OTHER_APPS_TYPE;
  const installsByDay = new Map<string, { installs: number; appCampaignInstalls: number }>();
  const installsByCampaign = new Map<string, number>();
  for (const row of installRows) {
    const date = row.segments?.date;
    if (!date || !isOurInstall(row)) continue;
    const day = installsByDay.get(date) ?? { installs: 0, appCampaignInstalls: 0 };
    const n = installsIn(row.metrics);
    day.installs += n;
    if (row.campaign?.advertisingChannelType === APP_CHANNEL) day.appCampaignInstalls += n;
    installsByDay.set(date, day);
    const campaignId = row.campaign?.id ?? "";
    installsByCampaign.set(campaignId, (installsByCampaign.get(campaignId) ?? 0) + n);
  }
  const totalsByDay = byDayOf(days);
  const daily = rangeDays(range).map((date) => ({
    date,
    ...sum(totalsByDay.get(date) ?? []),
    installs: installsByDay.get(date)?.installs ?? 0,
    appCampaignInstalls: installsByDay.get(date)?.appCampaignInstalls ?? 0,
    appCost: appCostByDay.get(date) ?? 0,
  }));

  const c = customer[0]?.customer ?? {};

  const networks = breakdown(networkRows, networkInstalls, (r) => r.segments?.adNetworkType, isOurInstall).map((n) => ({
    ...n,
    name: NETWORK_LABELS[n.key] ?? (n.key || "Unknown"),
    status: "",
  }));
  // Cities come as geoTargetConstants/<id>; one more query names them.
  const cityTotals = breakdown(cityRows, cityInstalls, (r) => r.segments?.geoTargetCity, isOurInstall);
  const cityIds = cityTotals.map((e) => e.key.split("/")[1]).filter((id) => id && /^\d+$/.test(id));
  const places = cityIds.length
    ? await search(
        token,
        `SELECT geo_target_constant.id, geo_target_constant.name, geo_target_constant.canonical_name FROM geo_target_constant WHERE geo_target_constant.id IN (${cityIds.join(", ")})`,
      )
    : [];
  const placeName = new Map(places.map((r) => [`geoTargetConstants/${r.geoTargetConstant?.id}`, cityName(r.geoTargetConstant)]));
  const cities = cityTotals.map((e) => ({ ...e, name: placeName.get(e.key) ?? "City not known", status: "" }));
  // Google's location report leaves out traffic it couldn't place; show that gap so the table adds up.
  const all = { ...sum(total), installs: daily.reduce((s, d) => s + d.installs, 0) };
  const placed = cities.reduce(
    (t, e) => ({ cost: t.cost + e.cost, impressions: t.impressions + e.impressions, clicks: t.clicks + e.clicks, installs: t.installs + e.installs }),
    { cost: 0, impressions: 0, clicks: 0, installs: 0 },
  );
  const gap = {
    cost: all.cost - placed.cost,
    impressions: all.impressions - placed.impressions,
    clicks: all.clicks - placed.clicks,
    installs: all.installs - placed.installs,
  };
  const unplaced = cities.find((e) => !e.key);
  if (gap.cost > 0.005 || gap.impressions > 0 || gap.clicks > 0 || gap.installs > 0) {
    if (unplaced) {
      unplaced.cost += Math.max(gap.cost, 0);
      unplaced.impressions += Math.max(gap.impressions, 0);
      unplaced.clicks += Math.max(gap.clicks, 0);
      unplaced.installs += Math.max(gap.installs, 0);
    } else {
      cities.push({ key: "", name: "City not known", status: "", ...gap });
    }
  }
  const groupsOf = (kind: GoogleGroup["kind"], metricRows: Row[], installs: Row[]): GoogleGroup[] => {
    const info = new Map(metricRows.map((r) => [r[kind]?.id, r]));
    return breakdown(metricRows, installs, (r) => r[kind]?.id, isOurInstall).map((g) => ({
      ...g,
      kind,
      campaignId: info.get(g.key)?.campaign?.id ?? "",
      name: info.get(g.key)?.[kind]?.name || "(no name)",
      status: info.get(g.key)?.[kind]?.status ?? "",
    }));
  };
  const assetGroups = groupsOf("assetGroup", assetGroupRows, assetGroupInstalls);
  const adGroups = groupsOf("adGroup", adGroupRows, adGroupInstalls);


  return {
    account: {
      name: c.descriptiveName || "Google Ads account",
      currency: c.currencyCode || "INR",
      timezone: c.timeZone || "",
      status: c.status || "ENABLED",
    },
    totals: sum(total),
    prev: sum(prevTotal),
    daily,
    campaigns: campaigns
      .map((r) => ({
        id: r.campaign?.id ?? "",
        name: r.campaign?.name || "(no name)",
        status: r.campaign?.status ?? "",
        channel: r.campaign?.advertisingChannelType ?? "",
        ...toTotals(r.metrics),
        installs: installsByCampaign.get(r.campaign?.id ?? "") ?? 0,
      }))
      .sort((a, b) => b.cost - a.cost || b.impressions - a.impressions),
    actions: actions
      .map((r) => ({
        name: r.segments?.conversionActionName || "(unnamed action)",
        category: r.segments?.conversionActionCategory ?? "",
        appInstall: isOurInstall(r),
        conversions: num(r.metrics?.conversions),
        allConversions: num(r.metrics?.allConversions),
      }))
      .filter((a) => a.conversions || a.allConversions)
      .sort((a, b) => b.conversions - a.conversions || b.allConversions - a.allConversions),
    installs: {
      total: daily.reduce((s, d) => s + d.installs, 0),
      appCampaigns: daily.reduce((s, d) => s + d.appCampaignInstalls, 0),
    },
    networks,
    cities,
    assetGroups,
    adGroups,
  };
}

/** An App ad with the videos and images shown during the selected dates. */
export type GoogleAppAd = {
  id: string;
  groupId: string;
  name: string | null;
  headline: string | null;
  media: { id: string; kind: "Video" | "Image"; title: string; url: string | null }[];
};

// Keep asset associations separate from the performance totals. One impression can use several assets.
async function readAppAds(range: StoreRange) {
  const rows = await search(await accessToken(), `SELECT ad_group.id, ad_group_ad.ad.id, ad_group_ad.ad.name,
    asset.id, asset.name, asset.type, asset.image_asset.full_size.url, asset.youtube_video_asset.youtube_video_id,
    asset.youtube_video_asset.youtube_video_title, asset.text_asset.text, ad_group_ad_asset_view.field_type, metrics.impressions
    FROM ad_group_ad_asset_view WHERE campaign.advertising_channel_type = '${APP_CHANNEL}'
    AND ${during(range.from, range.to)} AND metrics.impressions > 0`);
  const ads = new Map<string, GoogleAppAd>();
  // For unnamed ads, use the most frequently shown headline as a description.
  rows.sort((a, b) => num(b.metrics?.impressions) - num(a.metrics?.impressions));
  for (const { adGroup, adGroupAd, asset, adGroupAdAssetView } of rows) {
    const groupId = adGroup?.id;
    const id = adGroupAd?.ad?.id;
    if (!groupId || !id || !asset?.id) continue;
    const key = `${groupId}:${id}`;
    const ad: GoogleAppAd = ads.get(key) ?? { id, groupId, name: adGroupAd?.ad?.name?.trim() || null, headline: null, media: [] };
    ads.set(key, ad);
    if (adGroupAdAssetView?.fieldType === "HEADLINE") ad.headline ??= asset.textAsset?.text?.trim() || null;
    if (asset.type !== "YOUTUBE_VIDEO" && asset.type !== "IMAGE") continue;
    if (ad.media.some((item) => item.id === asset.id)) continue;
    const video = asset.youtubeVideoAsset;
    const image = asset.imageAsset?.fullSize?.url;
    const kind = asset.type === "IMAGE" ? "Image" : "Video";
    const url = video?.youtubeVideoId
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(video.youtubeVideoId)}`
      : image?.startsWith("https://") ? image : null;
    ad.media.push({ id: asset.id, kind, title: video?.youtubeVideoTitle || asset.name || `${kind} ${asset.id}`, url });
  }
  return [...ads.values()];
}

export async function loadGoogleAppAds(range: StoreRange) {
  if (googleAdsMissingEnv().length) return [];
  const result = await snapshot(GOOGLE_ADS_PLATFORM, `google-ads:app-ads:v1:${range.from}:${range.to}`, () => readAppAds(range), {
    freshFrom: await metaAdsSyncedAt().catch(() => null),
  });
  return result.data;
}

export type GoogleCreative = {
  key: string;
  name: string;
  /** e.g. "Video", "Headline". */
  kind: string;
  /** The video on YouTube. */
  url: string | null;
  /** From an App campaign: an install campaign. */
  app: boolean;
  spend: number;
  impressions: number;
  clicks: number;
  /** As in the Installs column of Google Ads (see INSTALLS). Assets shown together each count the install. */
  installs: number;
  /** Google's reason when it's in use but disapproved; null when it may run. */
  disapproved: string | null;
};

/** "LOK_SABHA_ELECTION_ADS_IN_INDIA" → "Lok sabha election ads in India". */
const plainWords = (value: string) =>
  value.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()).replace(/\bindia\b/g, "India").replace(/\bus\b/g, "US");

async function readGoogleCreatives(range: StoreRange): Promise<GoogleCreative[]> {
  const rows = await search(
    await accessToken(),
    `SELECT campaign.id, campaign.advertising_channel_type, asset.id, asset.type, asset.name, asset.text_asset.text, asset.youtube_video_asset.youtube_video_id, asset.youtube_video_asset.youtube_video_title, ad_group_ad_asset_view.field_type, ad_group_ad_asset_view.enabled, ad_group_ad_asset_view.policy_summary, metrics.cost_micros, metrics.impressions, metrics.clicks, ${INSTALLS} FROM ad_group_ad_asset_view WHERE ${during(range.from, range.to)}`,
  );
  const out = new Map<string, GoogleCreative>();
  for (const { campaign, asset, adGroupAdAssetView: use, metrics } of rows) {
    if (!asset?.id) continue;
    const field = use?.fieldType ?? asset.type ?? "";
    const app = campaign?.advertisingChannelType === APP_CHANNEL;
    // The same video can be in several ad groups: one row for it.
    const key = `${asset.id}:${field}:${app}`;
    const video = asset.youtubeVideoAsset;
    const entry = out.get(key) ?? {
      key,
      name: asset.textAsset?.text || video?.youtubeVideoTitle || asset.name || "(no name)",
      kind: field === "YOUTUBE_VIDEO" ? "Video" : plainWords(field || "Other"),
      url: video?.youtubeVideoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(video.youtubeVideoId)}` : null,
      app,
      spend: 0,
      impressions: 0,
      clicks: 0,
      installs: 0,
      disapproved: null,
    };
    out.set(key, entry);
    entry.spend += num(metrics?.costMicros) / 1_000_000;
    entry.impressions += num(metrics?.impressions);
    entry.clicks += num(metrics?.clicks);
    entry.installs += num(metrics?.biddableAppInstallConversions);
    if (use?.enabled !== false && use?.policySummary?.approvalStatus === "DISAPPROVED") {
      const topics = use.policySummary.policyTopicEntries ?? [];
      const topic = (topics.find((t) => t.type === "PROHIBITED") ?? topics[0])?.topic;
      entry.disapproved = topic ? plainWords(topic) : "Google gives no reason";
    }
  }
  return [...out.values()].sort((a, b) => b.installs - a.installs || b.spend - a.spend);
}

/** Rows of a `segments.date` query, by day. */
function byDayOf(rows: Row[]) {
  const byDay = new Map<string, Row[]>();
  for (const row of rows) {
    const date = row.segments?.date;
    if (date) byDay.set(date, [...(byDay.get(date) ?? []), row]);
  }
  return byDay;
}

/**
 * The saved copy for this range, read from Google first when it's older than the last Meta Ads sync
 * (or a Fetch now), so Google and Meta show the same moment. Before Meta's first sync: once a day.
 * The "v12" keys hold App-campaign spend per day, installs (also per campaign) as Google's Installs column counts them, and
 * the ad groups and asset groups with their campaign; older copies are never read.
 */
const readLoadGoogleAds = async (range: StoreRange) =>
  snapshot(GOOGLE_ADS_PLATFORM, `google-ads:v12:${range.from}:${range.to}`, () => readGoogleAds(range), {
    freshFrom: await metaAdsSyncedAt().catch(() => null),
  });

/** The videos and texts in the ads, saved and re-read like loadGoogleAds. */
export const loadGoogleCreatives = cached(
  "google-ads:creatives:v1",
  async (range: StoreRange) =>
    snapshot(GOOGLE_ADS_PLATFORM, `google-ads:creatives:v1:${range.from}:${range.to}`, () => readGoogleCreatives(range), {
      freshFrom: await metaAdsSyncedAt().catch(() => null),
    }),
  { tags: ["ads"], ttl: ADS_TTL },
);

/**
 * The tracked link for Google ads that open a web link (Search, Display, Video): /r/google.
 * App campaigns send people straight to Google Play, so their installs only show in Google's own conversions.
 */
export const GOOGLE_LINK_CODE = "google";

export const getGoogleResults = (range: StoreRange) => getLinkResults(GOOGLE_LINK_CODE, range);

// Cached in Redis; see lib/cache.ts.
export const loadGoogleAds = cached("google-ads:loadGoogleAds:v12", readLoadGoogleAds, { tags: ["ads"], ttl: ADS_TTL });
