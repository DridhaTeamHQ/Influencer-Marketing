import { revalidatePath } from "next/cache";
import { CMS_PAGE_SIZE, cmsApiConfigured, fetchCmsUsers, type CmsUser } from "@/lib/app-users/cms-api";
import { prisma } from "@/lib/prisma";
import { routes } from "@/lib/routes";
import { errorMessage, mapLimit } from "@/lib/stores/shared";

/**
 * Copies the app's users from the DailyMattr admin API into AppUser.
 *
 * "recent" reads the newest pages until it reaches users older than the newest saved one (less a
 * margin, for users whose details changed); "full" reads every page. Users already saved are
 * updated, and a known platform is kept when the API has no device id. After a complete "full" read,
 * saved users the API no longer lists are removed, so the table holds only what the API returns.
 *
 * The API lists only users who verified their phone number, newest first, 100 per page.
 */

export type AppPlatform = "IOS" | "ANDROID";
/** [user id, joined at (ISO, UTC), platform or null, phone verified, referral code or null] */
type AppUserRow = [string, string, AppPlatform | null, boolean, string | null];

export type AppUsersSyncResult =
  | { ok: true; mode: "recent" | "full"; read: number; added: number; removed: number; pages: number }
  | { ok: false; error: string };

const SYNCED_KEY = "APP_USERS:synced";
const ERROR_KEY = "APP_USERS:error";
/** Page loads read the API again only when the last sync is older than this. */
export const APP_USERS_STALE_MS = 10 * 60_000;
/** "recent" re-reads users who joined up to this long before the newest saved one. */
const OVERLAP_MS = 2 * 86_400_000;
const RECENT_MAX_PAGES = 30;
const PARALLEL_PAGES = 4;
const CHUNK = 5_000;

// iOS gives an identifierForVendor (C12EA27A-C7A5-4B23-85EC-8A8FD5C55D9C), Android a 16-hex ANDROID_ID.
const IOS_DEVICE_ID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;
const ANDROID_DEVICE_ID = /^[0-9a-f]{16}$/i;

function platformOf(deviceId: string | null): AppPlatform | null {
  const id = deviceId?.trim() ?? "";
  if (IOS_DEVICE_ID.test(id)) return "IOS";
  if (ANDROID_DEVICE_ID.test(id)) return "ANDROID";
  return null;
}

function toRow(u: CmsUser): AppUserRow | null {
  const joined = Date.parse(u.created_at);
  if (u.user_id == null || Number.isNaN(joined)) return null;
  return [String(u.user_id), new Date(joined).toISOString(), platformOf(u.device_id), !!u.phone_verified, u.referral_code?.trim().toUpperCase() || null];
}

async function save(rows: AppUserRow[]) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK);
    await prisma.$executeRaw`
      INSERT INTO "AppUser" ("id", "joinedAt", "platform", "phoneVerified", "referralCode", "updatedAt")
      SELECT u.id, u.joined::timestamptz AT TIME ZONE 'UTC', u.platform::"DeviceType", u.verified, u.code, now()
      FROM unnest(
        ${part.map((r) => r[0])}::text[],
        ${part.map((r) => r[1])}::text[],
        ${part.map((r) => r[2])}::text[],
        ${part.map((r) => r[3])}::boolean[],
        ${part.map((r) => r[4])}::text[]
      ) AS u(id, joined, platform, verified, code)
      ON CONFLICT ("id") DO UPDATE SET
        "joinedAt" = EXCLUDED."joinedAt",
        "platform" = COALESCE(EXCLUDED."platform", "AppUser"."platform"),
        "phoneVerified" = EXCLUDED."phoneVerified",
        "referralCode" = EXCLUDED."referralCode",
        "updatedAt" = now()`;
  }
}

/** Newest first; keeps the first copy of a user that shifted pages while they were read. */
function unique(users: CmsUser[]) {
  const seen = new Set<string>();
  const rows: AppUserRow[] = [];
  for (const u of users) {
    const row = toRow(u);
    if (!row || seen.has(row[0])) continue;
    seen.add(row[0]);
    rows.push(row);
  }
  return rows;
}

async function readFull() {
  const first = await fetchCmsUsers(1);
  const rest = Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, i) => i + 2);
  const pages = await mapLimit(rest, PARALLEL_PAGES, (page) => fetchCmsUsers(page));
  return { users: [first, ...pages].flatMap((p) => p.items), pages: rest.length + 1, totalCount: first.totalCount };
}

async function readRecent(newest: Date) {
  const until = newest.getTime() - OVERLAP_MS;
  const users: CmsUser[] = [];
  let page = 1;
  for (; page <= RECENT_MAX_PAGES; page++) {
    const { items, totalPages } = await fetchCmsUsers(page);
    users.push(...items);
    const oldest = Date.parse(items.at(-1)?.created_at ?? "");
    if (items.length < CMS_PAGE_SIZE || page >= totalPages || oldest < until) break;
  }
  return { users, pages: Math.min(page, RECENT_MAX_PAGES), totalCount: null };
}

let running: Promise<AppUsersSyncResult> | null = null;

/** Reads the API and saves the users. A second call while one runs in this server waits for it. */
export function syncAppUsers(mode: "recent" | "full"): Promise<AppUsersSyncResult> {
  running ??= run(mode).finally(() => {
    running = null;
  });
  return running;
}

async function run(requested: "recent" | "full"): Promise<AppUsersSyncResult> {
  if (!cmsApiConfigured()) {
    return {
      ok: false,
      error: "Set DAILYMATTR_ADMIN_EMAIL and DAILYMATTR_ADMIN_PASSWORD (or a current DAILYMATTR_ADMIN_TOKEN) to read app users.",
    };
  }
  try {
    const [newest, lastSync] = await Promise.all([
      prisma.appUser.aggregate({ _max: { joinedAt: true } }),
      prisma.storeSync.findUnique({ where: { key: SYNCED_KEY } }),
    ]);
    // Until one full read has been saved, older users may be missing or out of date.
    const mode = requested === "recent" && newest._max.joinedAt && lastSync ? "recent" : "full";
    const { users, pages, totalCount } = mode === "recent" ? await readRecent(newest._max.joinedAt!) : await readFull();
    const rows = unique(users);

    const before = await prisma.appUser.count();
    await save(rows);
    const added = (await prisma.appUser.count()) - before;

    // Only when every user the API counts was read, so a cut-short read never removes anyone.
    let removed = 0;
    if (totalCount != null && rows.length >= totalCount) {
      removed = await prisma.$executeRaw`DELETE FROM "AppUser" WHERE NOT ("id" = ANY(${rows.map((r) => r[0])}::text[]))`;
    }

    await prisma.$transaction([
      prisma.storeSync.upsert({
        where: { key: SYNCED_KEY },
        create: { key: SYNCED_KEY, version: mode, syncedAt: new Date() },
        update: { version: mode, syncedAt: new Date() },
      }),
      prisma.storeSync.deleteMany({ where: { key: ERROR_KEY } }),
    ]);
    revalidate();
    return { ok: true, mode, read: rows.length, added, removed, pages };
  } catch (error) {
    const message = errorMessage(error);
    await prisma.storeSync
      .upsert({ where: { key: ERROR_KEY }, create: { key: ERROR_KEY, error: message, syncedAt: new Date() }, update: { error: message, syncedAt: new Date() } })
      .catch(() => {});
    return { ok: false, error: message };
  }
}

function revalidate() {
  try {
    revalidatePath(routes.appUsers);
    revalidatePath(routes.ads);
  } catch {
    // Called while a page renders, where revalidating isn't allowed; that page reads the new rows anyway.
  }
}

/** When the last successful sync finished, and the error of a later failed one. */
export async function appUsersSyncStatus() {
  const [synced, failed] = await Promise.all([
    prisma.storeSync.findUnique({ where: { key: SYNCED_KEY } }),
    prisma.storeSync.findUnique({ where: { key: ERROR_KEY } }),
  ]);
  return {
    syncedAt: synced?.syncedAt ?? null,
    error: failed?.error ?? null,
    errorAt: failed?.syncedAt ?? null,
  };
}

/** Called by the page: a quick "recent" sync if the saved users are more than a few minutes old. */
export async function syncAppUsersIfStale() {
  const { syncedAt, errorAt } = await appUsersSyncStatus();
  const last = Math.max(syncedAt?.getTime() ?? 0, errorAt?.getTime() ?? 0);
  if (Date.now() - last < APP_USERS_STALE_MS) return null;
  return syncAppUsers("recent");
}
