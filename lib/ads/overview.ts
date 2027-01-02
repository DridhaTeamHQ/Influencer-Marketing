import { cached, ADS_TTL } from "@/lib/cache";
import { googleGroupStateKey, loadCampaignStates, type CampaignState } from "@/lib/ads/campaign-status";
import { APP_CHANNEL, googleAdsMissingEnv, loadGoogleAds } from "@/lib/ads/google-ads";
import { createMetaAdsClient, metaAdsAccountId, type MetaAdsRow } from "@/lib/ads/meta-ads-api";
import { loadMetaAds } from "@/lib/ads/meta-ads";
import { metaAdsMissingEnv, readMetaAdsDays, readMetaAdsSyncState } from "@/lib/ads/meta-ads-sync";
import { prisma } from "@/lib/prisma";
import { META_ADS_PLATFORM } from "@/lib/social/snapshots";
import { rangeDays, type StoreRange } from "@/lib/stores/range";
import { errorMessage } from "@/lib/stores/shared";

/**
 * The Ads Overview: Meta Ads and Google Ads added together, all from the platforms' own reports.
 *
 * Spend, impressions, clicks and installs are each platform's own numbers, never changed, only added
 * up. Installs are what each platform credits to its install campaigns: Meta's "App installs" and
 * Google's installs of our app from its App campaigns. Cost per install only looks at days both platforms have numbers for,
 * and only at spend on campaigns that count installs: Meta counts them for App-install campaigns
 * only, so spend on its other campaigns (Traffic) is left out of cost per install, not of spend.
 */

/** Both ad accounts report in rupees; a platform in another currency is left out of the totals. */
export const OVERVIEW_CURRENCY = "INR";

export type PlatformKey = "meta" | "google";
export type Totals = { spend: number; impressions: number; clicks: number };
/** `installSpend`: the part of spend on campaigns that count installs; null when not known for the day. */
type Day = Totals & { installs: number | null; installSpend: number | null };

/** What the platform calls a group of ads inside a campaign. */
export type GroupKind = "ad set" | "ad group" | "asset group";
/** `stateKey`: where its state is in the platform's campaign states. */
export type OverviewGroup = Totals & { id: string; name: string; kind: GroupKind; stateKey: string; state: CampaignState | null; installs: number };

/**
 * `installs`: the platform's own count for the campaign; null when it isn't saved yet.
 * `kind`: install campaigns (Meta App-install objective, Google App) or clicks campaigns (the rest).
 */
export type OverviewCampaign = Totals & {
  platform: PlatformKey;
  kind: "installs" | "clicks";
  id: string;
  name: string;
  type: string | null;
  /** Running or not right now, as the platform says; null when it couldn't be read. */
  state: CampaignState | null;
  installs: number | null;
  /** Meta's ad sets, Google's ad groups or asset groups, most spent first; empty when they weren't asked for or couldn't be read. */
  groups: OverviewGroup[];
};

export type PlatformSummary = {
  key: PlatformKey;
  label: string;
  /** Why the platform isn't in the totals (not connected, no data, other currency); null when it is. */
  missing: string | null;
  /** The latest read failed and a saved copy is shown. */
  stale: string | null;
  updatedAt: Date | null;
  totals: Totals | null;
  /** The same number of days just before; null when it isn't known. */
  prev: Totals | null;
  /** Each day of the range the platform has numbers for; installs null when its count isn't in. */
  days: Map<string, Day>;
  /** Last day of the range it has numbers for. */
  through: string | null;
  /** Installs the platform credits to its ads, and its spend on install campaigns on the same days. */
  installs: { count: number; spend: number; costPerInstall: number | null } | null;
  /** Spend left out of cost per install: campaigns that don't count installs, by name. */
  leftOut: { id: string; name: string; spend: number }[];
  /** Campaigns whose type couldn't be read, so their spend still counts towards cost per install. */
  unknownCampaigns: number;
  campaigns: OverviewCampaign[];
  /** Campaign numbers don't cover every day of the range. */
  campaignsPartial: boolean;
};

export type OverviewDay = {
  date: string;
  meta: number | null;
  google: number | null;
  metaInstalls: number | null;
  googleInstalls: number | null;
  /** Spend of every platform in the totals; null when one of them has no numbers for the day. */
  spend: number | null;
  /** The part of `spend` on campaigns that count installs: what cost per install divides. */
  installSpend: number | null;
  clicks: number | null;
  /** Installs of every platform in the totals; null when one of them has no count for the day. */
  installs: number | null;
};

export type AdsOverviewData = {
  platforms: PlatformSummary[];
  /** The platforms whose numbers are in the totals. */
  included: PlatformSummary[];
  totals: Totals | null;
  prev: Totals | null;
  days: OverviewDay[];
  /** Days every platform has spend and installs for: the only days cost per install looks at. */
  counted: { days: number; spend: number; installs: number; costPerInstall: number | null; through: string | null };
  campaigns: OverviewCampaign[];
};

const empty = (key: PlatformKey, label: string, missing: string): PlatformSummary => ({
  key,
  label,
  missing,
  stale: null,
  updatedAt: null,
  totals: null,
  prev: null,
  days: new Map(),
  through: null,
  installs: null,
  leftOut: [],
  unknownCampaigns: 0,
  campaigns: [],
  campaignsPartial: false,
});

const otherCurrency = (currency: string) => `Reports in ${currency}, so it isn’t added to the ₹ totals`;

/** Installs a platform credits to its ads, and its install-campaign spend on the days it has both for. */
function installTotals(days: Map<string, Day>) {
  const known = [...days.values()].filter((d) => d.installs !== null && d.installSpend !== null);
  if (!known.length) return null;
  const count = known.reduce((s, d) => s + (d.installs ?? 0), 0);
  const spend = known.reduce((s, d) => s + (d.installSpend ?? 0), 0);
  return { count, spend, costPerInstall: count ? spend / count : null };
}

/** Meta objectives whose campaigns Meta counts app installs for. */
const INSTALL_OBJECTIVES = new Set(["OUTCOME_APP_PROMOTION", "APP_INSTALLS", "MOBILE_APP_INSTALLS"]);

/**
 * Each campaign's objective, saved once: an objective can't change after a campaign is made, so Meta
 * is only asked about campaigns it hasn't been asked about. Missing ones stay unknown.
 */
async function metaObjectives(accountId: string, ids: string[], savedOnly = false) {
  const key = `ads-campaign-objectives:${accountId}`;
  const where = { platform_key: { platform: META_ADS_PLATFORM, key } } as const;
  const row = await prisma.socialSnapshot.findUnique({ where, select: { data: true } });
  const saved = { ...((row?.data as Record<string, string> | null) ?? {}) };
  const missing = ids.filter((id) => !saved[id]);
  const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
  if (savedOnly || !missing.length || !token) return saved;

  const client = createMetaAdsClient(accountId, token);
  let found = 0;
  for (const id of missing) {
    try {
      const objective = await client.objective(id);
      if (objective) {
        saved[id] = objective;
        found++;
      }
    } catch {
      break; // Meta is down or rate limited: try the rest next time.
    }
  }
  if (found) {
    const fields = { data: saved, fetchedAt: new Date(), error: null, failedAt: null };
    await prisma.socialSnapshot.upsert({ where, create: { platform: META_ADS_PLATFORM, key, ...fields }, update: fields });
  }
  return saved;
}

/**
 * Meta spend per day on campaigns that count installs (App-install campaigns), for each day the
 * campaign report covers, plus the campaigns left out and their spend.
 */
async function readMetaInstallSpend(range: StoreRange, savedOnly = false) {
  const accountId = metaAdsAccountId();
  const state = await readMetaAdsSyncState(accountId);
  const coverage = state.coverage.campaigns;
  if (!coverage) {
    return { days: [] as [string, number][], leftOut: [] as { id: string; name: string; spend: number }[], clickIds: [] as string[], unknown: 0 };
  }
  const rows = await readMetaAdsDays(accountId, "campaigns", range);
  const ids = [...new Set(rows.map((r) => r.campaign_id).filter((id): id is string => Boolean(id)))];
  const objectives = await metaObjectives(accountId, ids, savedOnly);
  const counts = (id: string | undefined) => !id || !objectives[id] || INSTALL_OBJECTIVES.has(objectives[id]);

  const byDay = new Map<string, number>();
  const leftOut = new Map<string, { id: string; name: string; spend: number }>();
  for (const row of rows) {
    const spend = Number(row.spend) || 0;
    if (!row.date_start) continue;
    if (counts(row.campaign_id)) {
      byDay.set(row.date_start, (byDay.get(row.date_start) ?? 0) + spend);
    } else {
      const entry = leftOut.get(row.campaign_id!) ?? { id: row.campaign_id!, name: row.campaign_name ?? "(no name)", spend: 0 };
      entry.spend += spend;
      leftOut.set(row.campaign_id!, entry);
    }
  }
  return {
    days: rangeDays(range)
      .filter((date) => date >= coverage.from && date <= coverage.to)
      .map((date): [string, number] => [date, byDay.get(date) ?? 0]),
    leftOut: [...leftOut.values()].filter((c) => c.spend > 0).sort((a, b) => b.spend - a.spend),
    /** Every campaign in these dates whose objective isn't an install one, spend or not: the clicks campaigns. */
    clickIds: ids.filter((id) => !counts(id)),
    unknown: ids.filter((id) => !objectives[id]).length,
  };
}

// Cached in Redis; see lib/cache.ts.
export const loadMetaInstallSpend = cached("ads-overview:metaInstallSpend:v3", readMetaInstallSpend, { tags: ["ads"], ttl: ADS_TTL });

/** Meta's own install count on a day's account row: "App installs" in Ads Manager. */
export function metaInstalls(row: MetaAdsRow) {
  const find = (type: string) => row.actions?.find((a) => a.action_type === type)?.value;
  return Number(find("omni_app_install") ?? find("mobile_app_install") ?? 0) || 0;
}

/** Meta's own install count per day, for each saved day of the range. */
async function readMetaInstallDays(range: StoreRange): Promise<[string, number][]> {
  const accountId = metaAdsAccountId();
  const state = await readMetaAdsSyncState(accountId);
  const coverage = state.coverage.actions;
  if (!coverage) return [];
  const rows = await readMetaAdsDays(accountId, "actions", range);
  const byDay = new Map<string, number>();
  for (const row of rows) {
    if (row.date_start) byDay.set(row.date_start, (byDay.get(row.date_start) ?? 0) + metaInstalls(row));
  }
  return rangeDays(range)
    .filter((date) => date >= coverage.from && date <= coverage.to)
    .map((date) => [date, byDay.get(date) ?? 0]);
}

export type PhoneCounts = Record<PhonePlatform, number>;

/**
 * Sign-ups Meta credits to its install campaigns per day ("Registrations completed" in Ads Manager),
 * split like readMetaInstallPhoneDays, for each day the per-campaign report covers.
 */
async function readMetaRegistrationDays(range: StoreRange): Promise<[string, PhoneCounts][]> {
  if (metaAdsMissingEnv().length) return [];
  const accountId = metaAdsAccountId();
  const coverage = (await readMetaAdsSyncState(accountId)).coverage.campaignInstalls;
  if (!coverage) return [];
  const rows = await readMetaAdsDays(accountId, "campaignInstalls", range);
  const objectives = await metaObjectives(accountId, [...new Set(rows.map((r) => r.campaign_id).filter((id): id is string => Boolean(id)))]);
  const none = (): PhoneCounts => ({ android: 0, ios: 0, unknown: 0 });
  const byDay = new Map<string, PhoneCounts>();
  for (const row of rows) {
    const objective = objectives[row.campaign_id ?? ""];
    if (!row.date_start || (objective && !INSTALL_OBJECTIVES.has(objective))) continue;
    const find = (type: string) => row.actions?.find((a) => a.action_type === type)?.value;
    const n = Number(find("omni_complete_registration") ?? find("complete_registration") ?? 0) || 0;
    const day = byDay.get(row.date_start) ?? none();
    day[phonePlatformOf(row.campaign_name ?? "")] += n;
    byDay.set(row.date_start, day);
  }
  return rangeDays(range)
    .filter((date) => date >= coverage.from && date <= coverage.to)
    .map((date) => [date, byDay.get(date) ?? none()]);
}

// Cached in Redis; see lib/cache.ts.
export const loadMetaRegistrationDays = cached("ads-overview:metaRegistrationDays:v2", readMetaRegistrationDays, { tags: ["ads"], ttl: ADS_TTL });

export type PhonePlatform = "android" | "ios" | "unknown";

/** Meta only says which phones an install campaign is for in its name, e.g. "App installs || Dec || IOS". */
export function phonePlatformOf(campaignName: string): PhonePlatform {
  const [ios, android] = [/\b(ios|iphone)\b/i.test(campaignName), /\bandroid\b/i.test(campaignName)];
  return ios === android ? "unknown" : ios ? "ios" : "android";
}

export type PhoneDay = { date: string; phones: { phone: PhonePlatform; spend: number; installs: number | null }[] };

/**
 * Meta's install campaigns per day, split into Android and iOS campaigns. Installs are null on days
 * the per-campaign install report doesn't cover.
 */
async function readMetaInstallPhoneDays(range: StoreRange): Promise<PhoneDay[]> {
  if (metaAdsMissingEnv().length) return [];
  const accountId = metaAdsAccountId();
  const { coverage } = await readMetaAdsSyncState(accountId);
  if (!coverage.campaigns) return [];
  const [spendRows, installRows] = await Promise.all([
    readMetaAdsDays(accountId, "campaigns", range),
    coverage.campaignInstalls ? readMetaAdsDays(accountId, "campaignInstalls", range) : [],
  ]);
  const objectives = await metaObjectives(accountId, [
    ...new Set([...spendRows, ...installRows].map((r) => r.campaign_id).filter((id): id is string => Boolean(id))),
  ]);
  const counts = (id: string | undefined) => !id || !objectives[id] || INSTALL_OBJECTIVES.has(objectives[id]);
  const covered = (date: string) =>
    Boolean(coverage.campaignInstalls && date >= coverage.campaignInstalls.from && date <= coverage.campaignInstalls.to);

  const byDay = new Map<string, Map<PhonePlatform, { spend: number; installs: number | null }>>();
  const add = (row: MetaAdsRow, spend: number, installs: number) => {
    if (!row.date_start || !counts(row.campaign_id)) return;
    const phone = phonePlatformOf(row.campaign_name ?? "");
    const day = byDay.get(row.date_start) ?? new Map();
    byDay.set(row.date_start, day);
    const entry = day.get(phone) ?? { spend: 0, installs: covered(row.date_start) ? 0 : null };
    entry.spend += spend;
    if (entry.installs !== null) entry.installs += installs;
    day.set(phone, entry);
  };
  for (const row of spendRows) add(row, Number(row.spend) || 0, 0);
  for (const row of installRows) add(row, 0, metaInstalls(row));
  return [...byDay].map(([date, phones]) => ({ date, phones: [...phones].map(([phone, n]) => ({ phone, ...n })) }));
}

// Cached in Redis; see lib/cache.ts.
export const loadMetaInstallPhoneDays = cached("ads-overview:metaInstallPhoneDays", readMetaInstallPhoneDays, { tags: ["ads"], ttl: ADS_TTL });

/**
 * Meta's own install count per campaign over the range. From the saved daily report once the sync
 * has saved it; until then read live from Meta (one call, cached below). Null when neither works.
 */
async function readMetaCampaignInstalls(range: StoreRange): Promise<[string, number][] | null> {
  const accountId = metaAdsAccountId();
  const state = await readMetaAdsSyncState(accountId);
  let rows: MetaAdsRow[];
  if (state.coverage.campaignInstalls) {
    rows = await readMetaAdsDays(accountId, "campaignInstalls", range);
  } else {
    const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
    if (!token || (state.retryAt ?? 0) > Date.now()) return null;
    try {
      rows = await createMetaAdsClient(accountId, token).campaignInstallTotals(range);
    } catch {
      return null;
    }
  }
  const byCampaign = new Map<string, number>();
  for (const row of rows) {
    if (row.campaign_id) byCampaign.set(row.campaign_id, (byCampaign.get(row.campaign_id) ?? 0) + metaInstalls(row));
  }
  return [...byCampaign];
}

// Cached in Redis; see lib/cache.ts.
export const loadMetaCampaignInstalls = cached("ads-overview:metaCampaignInstalls:v2", readMetaCampaignInstalls, { tags: ["ads"], ttl: ADS_TTL });

export type MetaAdSet = {
  id: string;
  name: string;
  spend: number;
  impressions: number;
  /** Unique people over the whole range; null when Meta couldn't be asked. */
  reach: number | null;
  linkClicks: number;
  installs: number;
};

/**
 * The ad sets inside each campaign, by campaign ID, most spent first. Their numbers come from the
 * saved daily report, so they add up to the campaign's; reach can't be added up over days, so it is
 * read live. Until the sync has saved the report, everything is the live numbers. Null when neither works.
 */
async function readMetaAdSets(range: StoreRange): Promise<Record<string, MetaAdSet[]> | null> {
  const accountId = metaAdsAccountId();
  const state = await readMetaAdsSyncState(accountId);
  const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
  const live =
    token && (state.retryAt ?? 0) <= Date.now()
      ? await createMetaAdsClient(accountId, token).adsetTotals(range).catch(() => null)
      : null;
  // Only when it's as recent as the campaign report it's shown next to.
  const coverage = state.coverage.adsetInstalls;
  const saved = coverage && coverage.to >= (state.coverage.campaigns?.to ?? "");
  const rows = saved ? await readMetaAdsDays(accountId, "adsetInstalls", range) : live;
  if (!rows) return null;

  const reach = new Map(live?.map((row) => [row.adset_id, row.reach]));
  const adSets = new Map<string, MetaAdSet & { campaignId: string }>();
  for (const row of rows) {
    if (!row.campaign_id || !row.adset_id) continue;
    const entry = adSets.get(row.adset_id) ?? {
      campaignId: row.campaign_id,
      id: row.adset_id,
      name: "",
      spend: 0,
      impressions: 0,
      reach: reach.get(row.adset_id) == null ? null : Number(reach.get(row.adset_id)),
      linkClicks: 0,
      installs: 0,
    };
    // Days come oldest first, so a renamed ad set shows its latest name.
    entry.name = row.adset_name ?? (entry.name || "(no name)");
    entry.spend += Number(row.spend) || 0;
    entry.impressions += Number(row.impressions) || 0;
    entry.linkClicks += Number(row.inline_link_clicks) || 0;
    entry.installs += metaInstalls(row);
    adSets.set(row.adset_id, entry);
  }
  const byCampaign: Record<string, MetaAdSet[]> = {};
  for (const { campaignId, ...adSet } of [...adSets.values()].sort((a, b) => b.spend - a.spend)) {
    if (adSet.spend || adSet.impressions || adSet.linkClicks) (byCampaign[campaignId] ??= []).push(adSet);
  }
  return byCampaign;
}

// Cached in Redis; see lib/cache.ts.
export const loadMetaAdSets = cached("ads-overview:metaAdSets:v1", readMetaAdSets, { tags: ["ads"], ttl: ADS_TTL });

// Cached in Redis; see lib/cache.ts.
export const loadMetaInstallDays = cached("ads-overview:metaInstallDays", readMetaInstallDays, { tags: ["ads"], ttl: ADS_TTL });

async function metaSummary(range: StoreRange, withGroups: boolean, savedOnly: boolean): Promise<PlatformSummary> {
  const label = "Meta Ads";
  if (metaAdsMissingEnv().length) return empty("meta", label, "Not connected");
  let loaded: Awaited<ReturnType<typeof loadMetaAds>>;
  let installDays: [string, number][];
  let installSpend: Awaited<ReturnType<typeof loadMetaInstallSpend>>;
  let campaignInstalls: Awaited<ReturnType<typeof loadMetaCampaignInstalls>>;
  let adSets: Awaited<ReturnType<typeof loadMetaAdSets>>;
  try {
    [loaded, installDays, installSpend, campaignInstalls, adSets] = await Promise.all([
      savedOnly ? loadMetaAds(range, true) : loadMetaAds(range),
      loadMetaInstallDays(range),
      savedOnly ? loadMetaInstallSpend(range, true) : loadMetaInstallSpend(range),
      savedOnly ? null : loadMetaCampaignInstalls(range),
      withGroups ? loadMetaAdSets(range).catch(() => null) : null,
    ]);
  } catch (e) {
    return empty("meta", label, `Couldn’t read the saved Meta Ads data (${errorMessage(e)})`);
  }
  if (!loaded.data) {
    return empty("meta", label, loaded.coverage ? "No saved Meta Ads data for these dates yet" : "Waiting for the first Meta Ads sync");
  }
  const { account, totals, daily, campaigns } = loaded.data;
  if (account.currency !== OVERVIEW_CURRENCY) return empty("meta", label, otherCurrency(account.currency));

  const prev = loaded.partial ? null : loaded.data.prev;
  const installsByCampaign = campaignInstalls && new Map(campaignInstalls);
  const installsByDay = new Map(installDays);
  const installSpendByDay = new Map(installSpend.days);
  const clickIds = new Set(installSpend.clickIds);
  const days = new Map(
    daily.map((d) => [
      d.date,
      {
        spend: d.spend,
        impressions: d.impressions,
        clicks: d.linkClicks,
        installs: installsByDay.get(d.date) ?? null,
        installSpend: installSpendByDay.get(d.date) ?? null,
      },
    ]),
  );
  return {
    key: "meta",
    label,
    missing: null,
    stale: loaded.error,
    updatedAt: loaded.fetchedAt,
    totals: { spend: totals.spend, impressions: totals.impressions, clicks: totals.linkClicks },
    prev: prev && { spend: prev.spend, impressions: prev.impressions, clicks: prev.linkClicks },
    days,
    through: daily.at(-1)?.date ?? null,
    installs: installTotals(days),
    leftOut: installSpend.leftOut,
    unknownCampaigns: installSpend.unknown,
    campaigns: campaigns.map((c) => ({
      platform: "meta",
      kind: clickIds.has(c.id) ? "clicks" : "installs",
      id: c.id,
      name: c.name,
      type: null,
      state: null,
      spend: c.spend,
      impressions: c.impressions,
      clicks: c.linkClicks,
      installs: installsByCampaign ? (installsByCampaign.get(c.id) ?? 0) : null,
      groups: (adSets?.[c.id] ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        kind: "ad set",
        stateKey: g.id,
        state: null,
        spend: g.spend,
        impressions: g.impressions,
        clicks: g.linkClicks,
        installs: g.installs,
      })),
    })),
    campaignsPartial: loaded.campaignsPartial,
  };
}

async function googleSummary(range: StoreRange, channelLabel: (channel: string) => string): Promise<PlatformSummary> {
  const label = "Google Ads";
  if (googleAdsMissingEnv().length) return empty("google", label, "Not connected");
  let loaded: Awaited<ReturnType<typeof loadGoogleAds>>;
  try {
    loaded = await loadGoogleAds(range);
  } catch (e) {
    return empty("google", label, `Couldn’t read Google Ads just now (${errorMessage(e)})`);
  }
  const { account, totals, prev, daily, campaigns, adGroups, assetGroups } = loaded.data;
  if (account.currency !== OVERVIEW_CURRENCY) return empty("google", label, otherCurrency(account.currency));

  const days = new Map(
    // Only App campaigns are install campaigns; the rest (Performance Max "Clicks", Search...) buys
    // clicks to the /r/google link, like Meta's Traffic campaigns, so neither its spend nor any
    // installs Google credits to it count towards installs or cost per install.
    daily.map((d) => [
      d.date,
      { spend: d.cost, impressions: d.impressions, clicks: d.clicks, installs: d.appCampaignInstalls, installSpend: d.appCost },
    ]),
  );
  const leftOut = campaigns
    .filter((c) => c.channel !== APP_CHANNEL && c.cost > 0)
    .map((c) => ({ id: c.id, name: c.name, spend: c.cost }))
    .sort((a, b) => b.spend - a.spend);
  return {
    key: "google",
    label,
    missing: null,
    stale: loaded.error,
    updatedAt: loaded.fetchedAt,
    totals: { spend: totals.cost, impressions: totals.impressions, clicks: totals.clicks },
    prev: { spend: prev.cost, impressions: prev.impressions, clicks: prev.clicks },
    days,
    through: daily.at(-1)?.date ?? null,
    installs: installTotals(days),
    leftOut,
    unknownCampaigns: 0,
    campaigns: campaigns.map((c) => ({
      platform: "google",
      kind: c.channel === APP_CHANNEL ? "installs" : "clicks",
      id: c.id,
      name: c.name,
      type: channelLabel(c.channel),
      state: null,
      spend: c.cost,
      impressions: c.impressions,
      clicks: c.clicks,
      installs: c.installs,
      groups: [...adGroups, ...assetGroups]
        .filter((g) => g.campaignId === c.id)
        .map((g) => ({
          id: g.key,
          name: g.name,
          kind: g.kind === "adGroup" ? "ad group" : "asset group",
          stateKey: googleGroupStateKey(g.kind, g.key),
          state: null,
          spend: g.cost,
          impressions: g.impressions,
          clicks: g.clicks,
          installs: g.installs,
        })),
    })),
    campaignsPartial: false,
  };
}

/** Adds numbers up; null as soon as one of them is null. */
function sumKnown(values: (number | null)[]) {
  let total = 0;
  for (const value of values) {
    if (value === null) return null;
    total += value;
  }
  return total;
}

const addTotals = (list: Totals[]): Totals =>
  list.reduce((a, b) => ({ spend: a.spend + b.spend, impressions: a.impressions + b.impressions, clicks: a.clicks + b.clicks }), {
    spend: 0,
    impressions: 0,
    clicks: 0,
  });

/**
 * `withGroups`: also the ad sets inside Meta's campaigns, which can take one more call to Meta.
 * `savedOnly`: never asks Meta, only what its last sync saved; campaigns then have no state or installs.
 */
export async function getAdsOverview(
  range: StoreRange,
  channelLabel: (channel: string) => string,
  { withGroups = false, savedOnly = false }: { withGroups?: boolean; savedOnly?: boolean } = {},
): Promise<AdsOverviewData> {
  const [meta, google, states] = await Promise.all([
    metaSummary(range, withGroups, savedOnly),
    googleSummary(range, channelLabel),
    savedOnly ? { meta: null, google: null } : loadCampaignStates(),
  ]);
  const platforms = [meta, google];
  const included = platforms.filter((p) => !p.missing);
  const dayOf = (key: PlatformKey, date: string) => included.find((p) => p.key === key)?.days.get(date) ?? null;

  const days: OverviewDay[] = rangeDays(range).map((date) => {
    const parts = included.map((p) => p.days.get(date) ?? null);
    return {
      date,
      meta: dayOf("meta", date)?.spend ?? null,
      google: dayOf("google", date)?.spend ?? null,
      metaInstalls: dayOf("meta", date)?.installs ?? null,
      googleInstalls: dayOf("google", date)?.installs ?? null,
      spend: included.length ? sumKnown(parts.map((d) => d?.spend ?? null)) : null,
      installSpend: included.length ? sumKnown(parts.map((d) => d?.installSpend ?? null)) : null,
      clicks: included.length ? sumKnown(parts.map((d) => d?.clicks ?? null)) : null,
      installs: included.length ? sumKnown(parts.map((d) => d?.installs ?? null)) : null,
    };
  });

  const counted = days.filter((d) => d.installSpend !== null && d.installs !== null);
  const countedSpend = counted.reduce((s, d) => s + (d.installSpend ?? 0), 0);
  const countedInstalls = counted.reduce((s, d) => s + (d.installs ?? 0), 0);

  const totals = included.length ? addTotals(included.map((p) => p.totals!)) : null;
  const prevs = included.map((p) => p.prev);
  const prev = included.length && prevs.every((p) => p !== null) ? addTotals(prevs as Totals[]) : null;

  return {
    platforms,
    included,
    totals,
    prev,
    days,
    counted: {
      days: counted.length,
      spend: countedSpend,
      installs: countedInstalls,
      costPerInstall: countedInstalls ? countedSpend / countedInstalls : null,
      through: counted.at(-1)?.date ?? null,
    },
    campaigns: included
      .flatMap((p) => p.campaigns)
      .map((c) => ({
        ...c,
        state: states[c.platform]?.[c.id] ?? null,
        groups: c.groups.map((g) => ({ ...g, state: states[c.platform]?.[g.stateKey] ?? null })),
      }))
      .sort((a, b) => b.spend - a.spend || b.impressions - a.impressions),
  };
}
