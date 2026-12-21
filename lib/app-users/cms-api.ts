/**
 * The DailyMattr CMS admin API, which lists the app's users.
 *
 * Signing in (POST /api/admin/auth/login) gives a token that lasts 24 hours. The token is kept in
 * memory and renewed with DAILYMATTR_ADMIN_EMAIL / DAILYMATTR_ADMIN_PASSWORD shortly before it
 * expires, or when the API refuses it. DAILYMATTR_ADMIN_TOKEN, if set, is tried first.
 */

const BASE_URL = (process.env.DAILYMATTR_ADMIN_API_URL?.trim() || "https://public.dailymattr.com").replace(/\/+$/, "");
/** The API refuses anything above 100. */
export const CMS_PAGE_SIZE = 100;
/** Renew a token this long before it runs out. */
const RENEW_MS = 5 * 60_000;
const TIMEOUT_MS = 30_000;

/** One user as GET /api/admin/users returns it. Only the fields the dashboard reads. */
export type CmsUser = {
  user_id: number;
  created_at: string;
  phone_verified: boolean | null;
  device_id: string | null;
  referral_code: string | null;
};

export type CmsUsersPage = { items: CmsUser[]; totalCount: number; totalPages: number; page: number };

export class CmsApiError extends Error {}

let current: { token: string; expiresAt: number } | null = null;

/** When a JWT expires (ms), or 0 if it can't be read. */
function expiresAt(token: string) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

const usable = (t: { expiresAt: number } | null) => !!t && t.expiresAt - RENEW_MS > Date.now();

export function cmsApiConfigured() {
  const envToken = process.env.DAILYMATTR_ADMIN_TOKEN?.trim();
  const hasLogin = !!process.env.DAILYMATTR_ADMIN_EMAIL?.trim() && !!process.env.DAILYMATTR_ADMIN_PASSWORD;
  return hasLogin || (!!envToken && expiresAt(envToken) > Date.now());
}

async function request(path: string, init: RequestInit) {
  try {
    return await fetch(`${BASE_URL}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "couldn’t be reached";
    throw new CmsApiError(`The DailyMattr admin API ${reason}.`);
  }
}

async function login() {
  const email = process.env.DAILYMATTR_ADMIN_EMAIL?.trim();
  const password = process.env.DAILYMATTR_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new CmsApiError(
      "The DailyMattr admin token has expired. Set DAILYMATTR_ADMIN_EMAIL and DAILYMATTR_ADMIN_PASSWORD so it renews by itself.",
    );
  }
  const res = await request("/api/admin/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json().catch(() => null)) as { data?: { token?: string }; message?: string } | null;
  const token = body?.data?.token;
  if (!res.ok || !token) {
    throw new CmsApiError(`Signing in to the DailyMattr admin API failed (${res.status}${body?.message ? `: ${body.message}` : ""}).`);
  }
  current = { token, expiresAt: expiresAt(token) || Date.now() + 23 * 3_600_000 };
  return token;
}

async function token({ fresh = false } = {}) {
  if (!fresh && usable(current)) return current!.token;
  const envToken = process.env.DAILYMATTR_ADMIN_TOKEN?.trim();
  if (!fresh && envToken) {
    const fromEnv = { token: envToken, expiresAt: expiresAt(envToken) };
    if (usable(fromEnv) && fromEnv.token !== current?.token) {
      current = fromEnv;
      return envToken;
    }
  }
  return login();
}

/** One page of app users, newest first. */
export async function fetchCmsUsers(page: number): Promise<CmsUsersPage> {
  const path = `/api/admin/users?limit=${CMS_PAGE_SIZE}&page=${page}`;
  let res = await request(path, { headers: { Authorization: `Bearer ${await token()}` } });
  if (res.status === 401 || res.status === 403) {
    // Expired or revoked before its time: sign in again once.
    current = null;
    res = await request(path, { headers: { Authorization: `Bearer ${await token({ fresh: true })}` } });
  }
  const body = (await res.json().catch(() => null)) as { data?: Partial<CmsUsersPage>; message?: string } | null;
  const data = body?.data;
  if (!res.ok || !data || !Array.isArray(data.items)) {
    throw new CmsApiError(`The DailyMattr admin API returned ${res.status} for page ${page}${body?.message ? `: ${body.message}` : ""}.`);
  }
  return {
    items: data.items,
    totalCount: Number(data.totalCount ?? data.items.length),
    totalPages: Number(data.totalPages ?? 1),
    page: Number(data.page ?? page),
  };
}
