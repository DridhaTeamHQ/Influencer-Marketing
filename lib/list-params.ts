/** Safe to import from client components (no database code). */
export const LIST_SORTS = {
  newest: "Newest first",
  name: "Name A–Z",
  clicks: "Most clicks (7 days)",
  signups: "Most sign-ups",
} as const;
export type ListSort = keyof typeof LIST_SORTS;
export type ListStatus = "all" | "active" | "paused";

/** Where today falls in the campaign's dates, like periodStatus in lib/format.ts. */
export const LIST_CAMPAIGNS = {
  all: "All campaigns",
  running: "Running",
  upcoming: "Upcoming",
  ended: "Ended",
  none: "No dates set",
} as const;
export type ListCampaign = keyof typeof LIST_CAMPAIGNS;

/** Platforms offered in the list filter, in display order. */
export const LIST_PLATFORMS = ["INSTAGRAM", "FACEBOOK", "LINKEDIN", "YOUTUBE", "X", "OTHER"] as const;
export type ListPlatform = (typeof LIST_PLATFORMS)[number] | "all";

export const PAGE_SIZE = 20;

export type ListParams = { q: string; status: ListStatus; sort: ListSort; platform: ListPlatform; campaign: ListCampaign };

type RawParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export function parseListParams(sp: RawParams): ListParams & { page: number } {
  const status = one(sp.status);
  const sort = one(sp.sort);
  const page = Number.parseInt(one(sp.page), 10);
  const platform = one(sp.platform).toUpperCase();
  const campaign = one(sp.campaign);
  return {
    q: one(sp.q).slice(0, 100),
    status: status === "active" || status === "paused" ? status : "all",
    platform: (LIST_PLATFORMS as readonly string[]).includes(platform) ? (platform as ListPlatform) : "all",
    campaign: campaign in LIST_CAMPAIGNS ? (campaign as ListCampaign) : "all",
    sort: sort in LIST_SORTS ? (sort as ListSort) : "newest",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Builds "?q=…&status=…" with defaults left out, so URLs stay short and shareable. */
export function listQuery(params: ListParams & { page?: number }) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.status !== "all") sp.set("status", params.status);
  if (params.platform !== "all") sp.set("platform", params.platform.toLowerCase());
  if (params.campaign !== "all") sp.set("campaign", params.campaign);
  if (params.sort !== "newest") sp.set("sort", params.sort);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const s = sp.toString();
  return s ? `?${s}` : "";
}
