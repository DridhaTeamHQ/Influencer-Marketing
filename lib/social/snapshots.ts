import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { errorMessage } from "@/lib/stores/shared";
import { invalidate } from "@/lib/cache";

/**
 * Instagram and Facebook (both Meta) block the app for a while when it calls them too often, so
 * their pages don't read live: each piece (the account, one date range's insights) is read from
 * Meta at most once a day, saved in SocialSnapshot, and every page load after that uses the saved
 * copy. "Fetch now" on the page reads again, a few times a day at most.
 *
 * A day runs on UTC dates (5:30 AM to 5:30 AM in India), the same days the date ranges use, so a
 * range's key and its "already read today" both change at the same moment.
 */

export type MetaPlatform = "INSTAGRAM" | "FACEBOOK" | typeof META_ADS_PLATFORM;

/**
 * Meta Ads stores account-scoped daily rows and sync status under this value.
 * The platform column has no "ads" value of its own.
 */
export const META_ADS_PLATFORM = "OTHER";

/**
 * Google Ads (lib/ads/google-ads.ts) saves its copies under the same value, with keys starting
 * "google-ads:". Its copies are re-read after each Meta Ads sync, so both show the same moment
 * (see loadGoogleAds), and after a "Fetch now" press, which syncs both and is also counted in
 * SocialFetch under this value (Meta Ads counts its presses in its own sync state).
 */
export const GOOGLE_ADS_PLATFORM = "OTHER";

/** "Fetch now" presses allowed per platform per day. */
export const MANUAL_FETCHES_PER_DAY = 2;

/** After a failed read, wait this long before asking Meta again (unless someone presses "Fetch now"). */
const RETRY_AFTER = 60 * 60_000;

const startOfToday = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

const latest = (...dates: (Date | null | undefined)[]) => new Date(Math.max(...dates.map((d) => d?.getTime() ?? 0)));

export type Snapshot<T> = {
  data: T;
  fetchedAt: Date;
  /** Set when today's read failed and this is an older copy. */
  error: string | null;
};

/** Reads in flight, so a page and the overview loading together ask Meta once. */
const inFlight = new Map<string, Promise<Snapshot<unknown>>>();

/**
 * The saved copy of one piece, read from Meta first when there's no copy from today (or from after
 * the last "Fetch now"). When Meta fails, falls back to the older copy with `error` set, and
 * doesn't ask again for an hour; with no copy at all, throws.
 */
export function snapshot<T>(
  platform: MetaPlatform,
  key: string,
  read: () => Promise<T>,
  options: SnapshotOptions = {},
): Promise<Snapshot<T>> {
  const id = `${platform}:${key}`;
  let pending = inFlight.get(id) as Promise<Snapshot<T>> | undefined;
  if (!pending) {
    pending = load(platform, key, read, options).finally(() => inFlight.delete(id));
    inFlight.set(id, pending);
  }
  return pending;
}

export type SnapshotOptions = {
  /** Also re-read once the saved copy is this old, instead of only once a day. */
  maxAgeMs?: number;
  /** Re-read copies saved before this, instead of once a day (a "Fetch now" press still counts). */
  freshFrom?: Date | null;
};

async function load<T>(platform: MetaPlatform, key: string, read: () => Promise<T>, { maxAgeMs, freshFrom: from }: SnapshotOptions): Promise<Snapshot<T>> {
  const [row, lastManual] = await Promise.all([
    prisma.socialSnapshot.findUnique({ where: { platform_key: { platform, key } } }),
    prisma.socialFetch.findFirst({ where: { platform }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  ]);
  const freshFrom = latest(from ?? startOfToday(), lastManual?.createdAt, maxAgeMs ? new Date(Date.now() - maxAgeMs) : null);
  const saved = row?.data != null && row.fetchedAt ? { data: row.data as T, fetchedAt: row.fetchedAt } : null;

  if (saved && saved.fetchedAt >= freshFrom) return { ...saved, error: null };

  const failedRecently = row?.failedAt && row.failedAt >= freshFrom && Date.now() - row.failedAt.getTime() < RETRY_AFTER;
  if (failedRecently) {
    const error = row?.error ?? "Meta didn't answer.";
    if (saved) return { ...saved, error };
    throw new Error(error);
  }

  const where = { platform_key: { platform, key } };
  try {
    const data = await read();
    const fetchedAt = new Date();
    const fields = { data: data as Prisma.InputJsonValue, fetchedAt, error: null, failedAt: null };
    await prisma.socialSnapshot.upsert({ where, create: { platform, key, ...fields }, update: fields });
    await invalidate("social", "ads");
    return { data, fetchedAt, error: null };
  } catch (e) {
    const error = errorMessage(e);
    const fields = { error, failedAt: new Date() };
    await prisma.socialSnapshot.upsert({ where, create: { platform, key, ...fields }, update: fields }).catch(() => {});
    if (saved) return { ...saved, error };
    throw e;
  }
}

/** Forgets every saved copy, e.g. when another account is connected. */
export async function clearSnapshots(platform: MetaPlatform) {
  await prisma.socialSnapshot.deleteMany({ where: { platform } });
  await invalidate("social", "ads");
}

export type FetchAllowance = { used: number; left: number; limit: number };

export async function fetchAllowance(platform: MetaPlatform): Promise<FetchAllowance> {
  const used = await prisma.socialFetch.count({ where: { platform, createdAt: { gte: startOfToday() } } });
  return { used, left: Math.max(MANUAL_FETCHES_PER_DAY - used, 0), limit: MANUAL_FETCHES_PER_DAY };
}

/**
 * "Fetch now": counts the press, which makes every saved copy of this platform out of date, so the
 * next load of each piece reads from Meta again. Refused once today's presses are used up.
 */
export async function requestManualFetch(platform: MetaPlatform) {
  return prisma.$transaction(
    async (tx) => {
      const used = await tx.socialFetch.count({ where: { platform, createdAt: { gte: startOfToday() } } });
      if (used >= MANUAL_FETCHES_PER_DAY) {
        return { ok: false as const, error: `Already fetched ${MANUAL_FETCHES_PER_DAY} times today. The data updates on its own tomorrow.` };
      }
      await tx.socialFetch.create({ data: { platform } });
      return { ok: true as const };
    },
    { isolationLevel: "Serializable" },
  ).then(async (result) => {
    if (result.ok) await invalidate("social", "ads");
    return result;
  });
}
