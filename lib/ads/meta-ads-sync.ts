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
import { parseStoreRange, shiftStoreDay, STORE_RANGES } from "@/lib/stores/range";
import { errorMessage, isoDay, missingEnv } from "@/lib/stores/shared";

const MANUAL_LIMIT = 1;
const RECENT_DAYS = 7;
const HISTORY_DAYS = 365;
const LEASE_MS = 180_000;

type Coverage = MetaAdsDates & { savedAt: string };
type SyncState = {
  account?: MetaAdsAccount;
  coverage: Partial<Record<MetaAdsSeries, Coverage>>;
  exact?: Record<string, MetaAdsRow>;
  campaignReach?: Record<string, Record<string, Pick<MetaAdsRow, "reach">>>;
  missed?: MetaAdsSeries[];
  error?: string | null;
  dailyDay?: string;
  manualDay?: string;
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

export function metaAdsSyncAllowance(state: SyncState) {
  const now = new Date();
  const running = (state.run?.expiresAt ?? 0) > now.getTime();
  const retryAt = state.retryAt ?? 0;
  const left = state.manualDay === isoDay(now) ? 0 : MANUAL_LIMIT;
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

function claimSync(accountId: string, trigger: "daily" | "manual") {
  return withSyncLock(accountId, async (tx, key, state) => {
    const day = isoDay(new Date());
    const allowance = metaAdsSyncAllowance(state);
    if (allowance.blocked) return { message: allowance.blocked };
    if (trigger === "daily" && state.dailyDay === day) return { message: "The daily Meta Ads sync was already started." };
    if (trigger === "manual" && !allowance.left) return { message: "Today's manual Meta Ads sync has already been used." };

    const id = randomUUID();
    const next = {
      ...state,
      // A manual run before the cron already covers today's automatic refresh.
      dailyDay: day,
      manualDay: trigger === "manual" ? day : state.manualDay,
      run: { id, expiresAt: Date.now() + LEASE_MS },
    };
    await saveState(tx, key, next);
    return { id, day, state: next };
  });
}

function syncDates(series: MetaAdsSeries, day: string, previous?: Coverage): MetaAdsDates {
  const history = shiftStoreDay(day, -(series === "overview" ? 2 * HISTORY_DAYS : HISTORY_DAYS));
  const recent = shiftStoreDay(day, -RECENT_DAYS);
  const afterPrevious = previous && shiftStoreDay(previous.to, 1);
  return {
    from: afterPrevious ? (afterPrevious < recent ? afterPrevious : recent) : history,
    to: shiftStoreDay(day, -1),
  };
}

function exactWindows(day: string) {
  const earliest = shiftStoreDay(day, -2 * HISTORY_DAYS);
  const ranges = Object.keys(STORE_RANGES).flatMap((range) => {
    const { from, to, prevFrom, prevTo } = parseStoreRange({ range }, day);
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
