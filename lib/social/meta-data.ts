import { getFacebookAccount, getFacebookInsights, type FacebookReport, type Page } from "@/lib/social/facebook";
import { getInstagramAccount, getInstagramInsights, type InstagramReport, type Profile } from "@/lib/social/instagram";
import { snapshot, type Snapshot } from "@/lib/social/snapshots";
import { rangeDays, type StoreRange } from "@/lib/stores/range";
import { cached, SOCIAL_TTL } from "@/lib/cache";

/**
 * What the Instagram and Facebook pages (and the overview) show, from the saved daily copies in
 * lib/social/snapshots.ts rather than live from Meta.
 */

type Freshness = {
  /** When the oldest of the pieces shown was read from Meta. */
  fetchedAt: Date;
  /** Set when today's read failed and older numbers are shown. */
  error: string | null;
};

const insightsKey = (range: StoreRange) => `insights:${range.from}:${range.to}`;

function freshness(...pieces: Snapshot<unknown>[]): Freshness {
  return {
    fetchedAt: new Date(Math.min(...pieces.map((p) => p.fetchedAt.getTime()))),
    error: pieces.find((p) => p.error)?.error ?? null,
  };
}

async function readLoadInstagram(range: StoreRange): Promise<Freshness & { profile: Profile; report: InstagramReport }> {
  const [account, insights] = await Promise.all([
    snapshot("INSTAGRAM", "account", getInstagramAccount),
    snapshot("INSTAGRAM", insightsKey(range), () => getInstagramInsights(range, rangeDays(range))),
  ]);
  const { profile, ...rest } = account.data;
  return { profile, report: { ...insights.data, ...rest }, ...freshness(account, insights) };
}

async function readLoadFacebook(range: StoreRange): Promise<Freshness & { page: Page; report: FacebookReport }> {
  const [account, insights] = await Promise.all([
    snapshot("FACEBOOK", "account", getFacebookAccount),
    snapshot("FACEBOOK", insightsKey(range), () => getFacebookInsights(range, rangeDays(range))),
  ]);
  return { page: account.data.page, report: { ...insights.data, posts: account.data.posts }, ...freshness(account, insights) };
}

// Cached in Redis; see lib/cache.ts.
export const loadInstagram = cached("social:loadInstagram", readLoadInstagram, { tags: ["social"], ttl: SOCIAL_TTL });
export const loadFacebook = cached("social:loadFacebook", readLoadFacebook, { tags: ["social"], ttl: SOCIAL_TTL });
