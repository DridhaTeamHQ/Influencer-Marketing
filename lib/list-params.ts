/** Safe to import from client components (no database code). */
export const LIST_SORTS = {
  newest: "Newest first",
  name: "Name A–Z",
  clicks: "Most clicks",
  signups: "Most sign-ups",
} as const;
export type ListSort = keyof typeof LIST_SORTS;
/** `ended`: the campaign's dates are over but the link still works; `paused`: the link is switched off. */
export const LIST_STATUSES = ["all", "active", "ended", "paused"] as const;
export type ListStatus = (typeof LIST_STATUSES)[number];

export const LIST_SIZES = {
  all: "Any followers",
  small: "Under 10K",
  medium: "10K to 50K",
  large: "Over 50K",
  unknown: "Not filled in",
} as const;
export type ListSize = keyof typeof LIST_SIZES;

/** Platforms offered in the list filter, in display order. */
export const LIST_PLATFORMS = ["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE", "X", "OTHER"] as const;
export type ListPlatform = (typeof LIST_PLATFORMS)[number] | "all";

export const PAGE_SIZE = 20;

export type ListParams = { q: string; status: ListStatus; sort: ListSort; platform: ListPlatform; size: ListSize };

type RawParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export function parseListParams(sp: RawParams): ListParams & { page: number } {
  const status = one(sp.status);
  const sort = one(sp.sort);
  const page = Number.parseInt(one(sp.page), 10);
  const platform = one(sp.platform).toUpperCase();
  const size = one(sp.size);
  return {
    q: one(sp.q).slice(0, 100),
    status: (LIST_STATUSES as readonly string[]).includes(status) ? (status as ListStatus) : "all",
    platform: (LIST_PLATFORMS as readonly string[]).includes(platform) ? (platform as ListPlatform) : "all",
    size: size in LIST_SIZES ? (size as ListSize) : "all",
    sort: sort in LIST_SORTS ? (sort as ListSort) : "newest",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** The params of a list as "?q=…&status=…" pairs, with defaults left out. */
export function listFilters(params: ListParams): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(listQuery(params)));
}

/** Builds "?q=…&status=…" with defaults left out, so URLs stay short and shareable. `dates`: the picked dates, kept as they are. */
export function listQuery(params: ListParams & { page?: number }, dates: Record<string, string> = {}) {
  const sp = new URLSearchParams(dates);
  if (params.q) sp.set("q", params.q);
  if (params.status !== "all") sp.set("status", params.status);
  if (params.platform !== "all") sp.set("platform", params.platform.toLowerCase());
  if (params.size !== "all") sp.set("size", params.size);
  if (params.sort !== "newest") sp.set("sort", params.sort);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const s = sp.toString();
  return s ? `?${s}` : "";
}
