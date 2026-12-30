import { randomUUID } from "node:crypto";
import {
  createMetaAdsClient,
  META_ADS_SERIES,
  MetaAdsSyncStopped,
  metaAdsAccountId,
  type MetaAdsAccount,
  type MetaAdsDates,
  type MetaAdsRow,
  type MetaAdsSeries,
} from "@/lib/ads/meta-ads-api";
import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { META_ADS_PLATFORM } from "@/lib/social/snapshots";
import { ADS_RANGE_KEYS, ADS_RANGE_OPTIONS, parseStoreRange, shiftStoreDay } from "@/lib/stores/range";
import { errorMessage, indiaToday, missingEnv } from "@/lib/stores/shared";

/** "Fetch now" presses a day (the Ads Overview's "Fetch now" uses one too). */
const MANUAL_LIMIT = 2;
const RECENT_DAYS = 7;
const HISTORY_DAYS = 365;
const LEASE_MS = 180_000;
/** The hour in India of the day's automatic fetch; vercel.json runs it then (03:30 UTC). */
const DAILY_FETCH_HOUR = 9;

type Coverage = MetaAdsDates & { savedAt: string };
type SyncState = {
  account?: MetaAdsAccount;
  coverage: Partial<Record<MetaAdsSeries, Coverage>>;
  exact?: Record<string, MetaAdsRow>;
  campaignReach?: Record<string, Record<string, Pick<MetaAdsRow, "reach">>>;
  missed?: MetaAdsSeries[];
  error?: string | null;
  manualDay?: string;
  /** Manual syncs on manualDay; missing on states saved when only one was allowed. */
  manualCount?: number;
  retryAt?: number;
  run?: { id: string; expiresAt: number } | null;
};

type SeriesUpdate = {
  series: MetaAdsSeries;
  dates: MetaAdsDates;
  coverage: Coverage;
  rows: Map<string, MetaAdsRow[]>;
};

type SyncResult =
  | { status: "saved" }
  | { status: "partial" | "skipped" | "failed"; message: string };

const emptyState = (): SyncState => ({ coverage: {} });
const statusKey = (accountId: string) => `ads-sync:${accountId}`;
const dailyKey = (accountId: string, series: MetaAdsSeries, date: string) => `ads-day:${accountId}:${series}:${date}`;
export const metaAdsWindowKey = ({ from, to }: MetaAdsDates) => `${from}:${to}`;

export const metaAdsMissingEnv = () => missingEnv(["META_ADS_ACCOUNT_ID", "META_ADS_ACCESS_TOKEN"]);

function seriesWhere(accountId: string, series: MetaAdsSeries, { from, to }: MetaAdsDates): Prisma.SocialSnapshotWhereInput {
  return {
    platform: META_ADS_PLATFORM,
    key: { gte: dailyKey(accountId, series, from), lte: dailyKey(accountId, series, to) },
  };
}

export async function readMetaAdsSyncState(accountId: string): Promise<SyncState> {
  const row = await prisma.socialSnapshot.findUnique({
    where: { platform_key: { platform: META_ADS_PLATFORM, key: statusKey(accountId) } },
    select: { data: true },
  });
  return (row?.data as SyncState | null) ?? emptyState();
}

export async function readMetaAdsDays(accountId: string, series: MetaAdsSeries, dates: MetaAdsDates) {
  const days = await prisma.socialSnapshot.findMany({
    where: seriesWhere(accountId, series, dates),
    select: { data: true },
    orderBy: { key: "asc" },
  });
  return days.flatMap(({ data }) => data as MetaAdsRow[]);
}

/** When the last Meta Ads sync (daily or Fetch now) saved, or null before the first one. */
export async function metaAdsSyncedAt() {
  const accountId = metaAdsAccountId();
  if (!/^\d+$/.test(accountId)) return null;
  const savedAt = (await readMetaAdsSyncState(accountId)).coverage.overview?.savedAt;
  return savedAt ? new Date(savedAt) : null;
}

export function metaAdsSyncAllowance(state: SyncState) {
  const now = new Date();
  const running = (state.run?.expiresAt ?? 0) > now.getTime();
  const retryAt = state.retryAt ?? 0;
  const used = state.manualDay === indiaToday() ? (state.manualCount ?? 1) : 0;
  const left = Math.max(MANUAL_LIMIT - used, 0);
  const blocked = running
    ? "A Meta Ads sync is already running."
    : retryAt > now.getTime()
      ? "Meta Ads is cooling down after a rate-limit warning."
      : undefined;
  return { left, limit: MANUAL_LIMIT, blocked };
}

function saveState(tx: Prisma.TransactionClient, key: string, state: SyncState) {
  return tx.socialSnapshot.upsert({
    where: { platform_key: { platform: META_ADS_PLATFORM, key } },
    create: { platform: META_ADS_PLATFORM, key, data: state },
    update: { data: state },
  });
}

/** Lock just the database claim or publish, never the network requests. */
function withSyncLock<T>(accountId: string, work: (tx: Prisma.TransactionClient, key: string, state: SyncState) => Promise<T>) {
  const key = statusKey(accountId);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
    const row = await tx.socialSnapshot.findUnique({
      where: { platform_key: { platform: META_ADS_PLATFORM, key } },
      select: { data: true },
    });
    return work(tx, key, (row?.data as SyncState | null) ?? emptyState());
  }, { timeout: 30_000 });
}

/** The saved numbers must be from after this: today's automatic fetch, or before that hour the start of the day. */
function dailyFetchTime() {
  const at = (hour: number) => Date.parse(`${indiaToday()}T${String(hour).padStart(2, "0")}:00:00+05:30`);
  return at(DAILY_FETCH_HOUR) <= Date.now() ? at(DAILY_FETCH_HOUR) : at(0);
}

function claimSync(accountId: string, trigger: "daily" | "manual") {
  return withSyncLock(accountId, async (tx, key, state) => {
    // The ad account reports in India time; "yesterday" must be India's yesterday.
    const day = indiaToday();
    const allowance = metaAdsSyncAllowance(state);
    if (allowance.blocked) return { message: allowance.blocked };
    const savedAt = state.coverage.overview?.savedAt;
    if (trigger === "daily" && savedAt && Date.parse(savedAt) >= dailyFetchTime()) return { message: "Today's Meta Ads fetch is already in." };
    if (trigger === "manual" && !allowance.left) return { message: `Meta Ads was already fetched ${MANUAL_LIMIT} times today.` };

    const id = randomUUID();
    const next = {
      ...state,
      manualDay: trigger === "manual" ? day : state.manualDay,
      manualCount: trigger === "manual" ? (state.manualDay === day ? (state.manualCount ?? 1) : 0) + 1 : state.manualCount,
      run: { id, expiresAt: Date.now() + LEASE_MS },
    };
    await saveState(tx, key, next);
    return { id, day, state: next };
  });
}

/** Up to today (so far): every run re-reads the last RECENT_DAYS, so a partial today is corrected later. */
function syncDates(series: MetaAdsSeries, day: string, previous?: Coverage): MetaAdsDates {
  const history = shiftStoreDay(day, -(series === "overview" ? 2 * HISTORY_DAYS : HISTORY_DAYS));
  const recent = shiftStoreDay(day, -RECENT_DAYS);
  const afterPrevious = previous && shiftStoreDay(previous.to, 1);
  return {
    from: afterPrevious ? (afterPrevious < recent ? afterPrevious : recent) : history,
    to: day,
  };
}

function exactWindows(day: string) {
  const earliest = shiftStoreDay(day, -2 * HISTORY_DAYS);
  // The quick ranges the Ads page offers, so their reach and frequency are exact.
  const ranges = ADS_RANGE_KEYS.flatMap((range) => {
    const { from, to, prevFrom, prevTo } = parseStoreRange({ range }, day, ADS_RANGE_OPTIONS);
    return [{ from, to }, { from: prevFrom, to: prevTo }];
  }).filter(({ from, to }) => from >= earliest && from <= to);
  return [...new Map(ranges.map((range) => [metaAdsWindowKey(range), range])).values()];
}

function groupDays(rows: MetaAdsRow[], { from, to }: MetaAdsDates) {
  const days = new Map<string, MetaAdsRow[]>();
  for (const row of rows) {
    const day = row.date_start;
    if (!day || day < from || day > to || row.date_stop !== day) {
      throw new Error("Meta Ads returned an unexpected daily reporting date.");
    }
    const entries = days.get(day);
    if (entries) entries.push(row);
    else days.set(day, [row]);
  }
  return days;
}

function publishSync(accountId: string, runId: string, state: SyncState, updates: SeriesUpdate[]) {
  return withSyncLock(accountId, async (tx, key, current) => {
    if (current.run?.id !== runId) return false;
    const now = new Date();
    for (const update of updates) {
      await tx.socialSnapshot.deleteMany({ where: seriesWhere(accountId, update.series, update.dates) });
      const data: Prisma.SocialSnapshotCreateManyInput[] = [...update.rows].map(([day, rows]) => ({
        platform: META_ADS_PLATFORM,
        key: dailyKey(accountId, update.series, day),
        data: rows,
        fetchedAt: now,
      }));
      if (data.length) await tx.socialSnapshot.createMany({ data });
      state.coverage[update.series] = update.coverage;
    }
    await saveState(tx, key, { ...state, run: null });
    return true;
  });
}

/** Reach, frequency and campaign reach for one date window, fetched when someone picks it. */
export type MetaAdsExactWindow = {
  account?: MetaAdsRow;
  campaignReach?: Record<string, Pick<MetaAdsRow, "reach">>;
  fetchedAt: string;
};

const exactKey = (accountId: string, dates: MetaAdsDates) => `ads-exact:${accountId}:${metaAdsWindowKey(dates)}`;
/** Windows ending this close to today can still change, so they're refetched once a day. */
const SETTLE_DAYS = 4;

/**
 * Exact totals for windows the sync didn't pre-fetch (dates from the picker). Saved windows are
 * read from the database; missing ones cost one Meta call per level, then are saved for next time.
 * Failures return nothing, so the page shows "—" instead of an error.
 */
export async function loadMetaAdsExactWindows(accountId: string, windows: MetaAdsDates[], state: SyncState) {
  const found = new Map<string, MetaAdsExactWindow>();
  if (!windows.length) return found;
  const today = indiaToday();
  const saved = await prisma.socialSnapshot.findMany({
    where: { platform: META_ADS_PLATFORM, key: { in: windows.map((w) => exactKey(accountId, w)) } },
    select: { key: true, data: true },
  });
  const byKey = new Map(saved.map((row) => [row.key, row.data as MetaAdsExactWindow]));
  const missing: MetaAdsDates[] = [];
  for (const window of windows) {
    const hit = byKey.get(exactKey(accountId, window));
    const settled = window.to < shiftStoreDay(today, -SETTLE_DAYS);
    if (hit && (settled || hit.fetchedAt.slice(0, 10) === today)) found.set(metaAdsWindowKey(window), hit);
    else missing.push(window);
  }

  const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
  if (!missing.length || !token || (state.retryAt ?? 0) > Date.now()) return found;
  const client = createMetaAdsClient(accountId, token);
  const fetched = new Map(missing.map((w) => [metaAdsWindowKey(w), { fetchedAt: new Date().toISOString() } as MetaAdsExactWindow]));
  let accountOk = false;
  try {
    for (const row of await client.exact(missing, "account")) {
      const entry = row.date_start && row.date_stop && fetched.get(`${row.date_start}:${row.date_stop}`);
      if (entry) entry.account = row;
    }
    accountOk = true;
    for (const row of await client.exact(missing, "campaign")) {
      const entry = row.date_start && row.date_stop && fetched.get(`${row.date_start}:${row.date_stop}`);
      if (entry && row.campaign_id && row.reach != null) (entry.campaignReach ??= {})[row.campaign_id] = { reach: row.reach };
    }
  } catch {
    // Keep whatever came back (campaign reach is optional); a rate limit is recorded below so the sync backs off too.
  }
  if (client.retryAt) {
    await withSyncLock(accountId, (tx, key, current) => saveState(tx, key, { ...current, retryAt: client.retryAt }));
  }
  for (const [windowKey, entry] of fetched) {
    // Meta returns no row for a window without delivery; that's still a valid "0 reach" answer.
    if (!entry.account && accountOk) entry.account = { reach: "0" };
    if (!entry.account) continue;
    const key = `ads-exact:${accountId}:${windowKey}`;
    await prisma.socialSnapshot.upsert({
      where: { platform_key: { platform: META_ADS_PLATFORM, key } },
      create: { platform: META_ADS_PLATFORM, key, data: entry, fetchedAt: new Date() },
      update: { data: entry, fetchedAt: new Date() },
    });
    found.set(windowKey, entry);
  }
  return found;
}

export async function syncMetaAds(trigger: "daily" | "manual"): Promise<SyncResult> {
  const accountId = metaAdsAccountId();
  const token = process.env.META_ADS_ACCESS_TOKEN?.trim();
  if (!/^\d+$/.test(accountId) || !token) {
    return { status: "failed", message: "Configure the Meta Ads account ID and token before syncing." };
  }
  const claim = await claimSync(accountId, trigger);
  if (!claim.id) return { status: "skipped", message: claim.message };

  const { day, id, state } = claim;
  const client = createMetaAdsClient(accountId, token);
  const updates: SeriesUpdate[] = [];
  let overviewError: string | null = null;
  let exactUpdated = 0;

  try {
    state.account = await client.account();
    for (const series of META_ADS_SERIES) {
      const previous = state.coverage[series];
      const dates = syncDates(series, day, previous);
      try {
        if (dates.from > dates.to) throw new Error("Invalid date range for the Meta Ads sync.");
        const rows = groupDays(await client.daily(series, dates), dates);
        updates.push({
          series,
          dates,
          rows,
          coverage: { from: previous?.from && previous.from < dates.from ? previous.from : dates.from, to: dates.to, savedAt: new Date().toISOString() },
        });
      } catch (error) {
        if (series === "overview") overviewError = errorMessage(error);
        if (error instanceof MetaAdsSyncStopped || (series === "overview" && !previous)) throw error;
      }
    }

    // Unique reach, frequency and average watch time need Meta's exact window totals.
    const windows = exactWindows(day);
    for (const level of ["account", "campaign"] as const) {
      try {
        const rows = await client.exact(windows, level);
        if (level === "account") {
          state.exact = Object.fromEntries(rows
            .filter((row) => row.date_start && row.date_stop)
            .map((row) => [`${row.date_start}:${row.date_stop}`, row]));
        } else {
          const byWindow: NonNullable<SyncState["campaignReach"]> = {};
          for (const row of rows) {
            if (!row.date_start || !row.date_stop || !row.campaign_id || row.reach == null) continue;
            const key = `${row.date_start}:${row.date_stop}`;
            (byWindow[key] ??= {})[row.campaign_id] = { reach: row.reach };
          }
          state.campaignReach = byWindow;
        }
        exactUpdated++;
      } catch (error) {
        if (error instanceof MetaAdsSyncStopped) throw error;
      }
    }
  } catch (error) {
    if (!updates.length) overviewError = errorMessage(error);
  }

  state.retryAt = client.retryAt;
  state.error = overviewError;
  state.missed = META_ADS_SERIES.filter((series) => !updates.some((update) => update.series === series));
  const saved = await publishSync(accountId, id, state, updates);
  if (!saved) return { status: "skipped", message: "Another Meta Ads sync took over." };
  if (!updates.length) return { status: "failed", message: overviewError ?? "Meta did not return any reports to save." };
  if (state.missed.length || exactUpdated !== 2) {
    return { status: "partial", message: "Some reports couldn’t refresh. Previously saved data was kept." };
  }
  return { status: "saved" };
}
