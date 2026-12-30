import gplay from "google-play-scraper";
import { cached } from "@/lib/cache";
import type { AppStore } from "@/lib/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { readAppStoreReviews } from "@/lib/stores/app-store";
import { dbDate } from "@/lib/stores/shared";

/** India, where the app is offered; both stores keep ratings per country. */
const COUNTRY = "in";
const REVIEWS = 10;

export type StoreReview = { id: string; stars: number; date: string; title: string | null; text: string };
export type StoreRating = {
  /** Average stars, 1 to 5; null before the first rating. */
  average: number | null;
  /** How many people rated. */
  count: number;
  /** Newest first. */
  reviews: StoreReview[];
};

/** Google Play's public store page: Play Console has no API for the average. */
async function playRating(): Promise<StoreRating> {
  const appId = process.env.GOOGLE_PLAY_PACKAGE_NAME!.trim();
  const [app, reviews] = await Promise.all([
    gplay.app({ appId, country: COUNTRY, lang: "en" }),
    // The package types its enum objects as single values.
    gplay.reviews({ appId, country: COUNTRY, lang: "en", sort: 2 as NonNullable<Parameters<typeof gplay.reviews>[0]["sort"]>, num: REVIEWS }),
  ]);
  return {
    average: app.score || null,
    count: app.ratings ?? 0,
    reviews: reviews.data.map((r) => ({
      id: r.id,
      stars: r.score,
      date: new Date(r.date).toISOString(),
      title: null,
      text: r.text ?? "",
    })),
  };
}

/** The average is on Apple's public lookup, the reviews in App Store Connect. */
async function appleRating(): Promise<StoreRating> {
  const id = encodeURIComponent(process.env.APP_STORE_APP_ID!.trim());
  const [res, reviews] = await Promise.all([
    fetch(`https://itunes.apple.com/lookup?id=${id}&country=${COUNTRY}`, { cache: "no-store" }),
    readAppStoreReviews(REVIEWS),
  ]);
  if (!res.ok) throw new Error(`Apple’s lookup answered ${res.status}`);
  const app = ((await res.json()) as { results?: { averageUserRating?: number; userRatingCount?: number }[] }).results?.[0];
  return { average: app?.averageUserRating || null, count: app?.userRatingCount ?? 0, reviews };
}

// Cached in Redis; see lib/cache.ts. A failed read throws, so it isn't kept.
export const getStoreRating = cached("stores:rating:v1", (store: AppStore) => (store === "GOOGLE_PLAY" ? playRating() : appleRating()), {
  tags: ["stores"],
  ttl: 6 * 60 * 60,
});

/**
 * Of the people who opened our Google Play page, how many installed: both from the same report, as
 * other installs (e.g. straight from an ad) never saw the page. Null without visitors in these dates.
 */
export async function getPlayPageRate({ from, to }: { from: string; to: string }) {
  const { _sum } = await prisma.storeStat.aggregate({
    where: { store: "GOOGLE_PLAY", report: "play_store_listing", split: "SOURCE", date: { gte: dbDate(from), lte: dbDate(to) } },
    _sum: { downloads: true, uniqueUsers: true },
  });
  const visitors = _sum.uniqueUsers ?? 0;
  return visitors ? { visitors, installs: _sum.downloads ?? 0 } : null;
}
