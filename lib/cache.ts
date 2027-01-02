import { createHash } from "node:crypto";
import { after } from "next/server";
import { Redis } from "@upstash/redis";

/**
 * A shared Redis cache for slow dashboard reads (Upstash, so it works on serverless).
 *
 * Each cached read names the data it depends on with tags. Whatever changes that data
 * calls `invalidate(tag)`, so pages show new data right away; the TTL is a safety net
 * for changes nothing announces, such as new clicks on tracking links.
 *
 * Without UPSTASH_REDIS_REST_URL/TOKEN, or if Redis fails, reads go straight to the source.
 */
export type CacheTag = "links" | "clicks" | "stores" | "social" | "ads";

/** Seconds to keep each kind of data. Clicks arrive all the time with nothing announcing them. */
export const CLICKS_TTL = 60;
/** Store, social and ads data change only through syncs and imports, which clear the cache. */
export const STORE_TTL = 15 * 60;
export const SOCIAL_TTL = 15 * 60;
export const ADS_TTL = 15 * 60;

const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN;
const redis = url && token ? new Redis({ url, token, automaticDeserialization: false, enableTelemetry: false }) : null;

/** Entries belong to one deployment, so a new release never reads data shaped by old code. */
const BUILD = (process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 12);
const PREFIX = `cache:${BUILD}:`;
/** Tag lists are shared by all deployments, so a change made anywhere clears every copy. */
const tagKey = (tag: CacheTag) => `cache-tag:${tag}`;
const TAG_LIST_TTL = 7 * 24 * 60 * 60;
/** Upstash rejects requests over 1 MB; skip caching anything close to that. */
const MAX_BYTES = 900_000;

// JSON loses Dates, Maps, Sets and BigInts; tag them so they come back as they were.
export function encode(value: unknown) {
  return JSON.stringify(value, function (this: Record<string, unknown>, key, encoded: unknown) {
    const raw = this[key];
    if (raw instanceof Date) return { $date: raw.getTime() };
    if (raw instanceof Map) return { $map: [...raw] };
    if (raw instanceof Set) return { $set: [...raw] };
    if (typeof raw === "bigint") return { $bigint: raw.toString() };
    return encoded;
  });
}

export function decode<T>(text: string): T {
  return JSON.parse(text, (_key, value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const keys = Object.keys(value);
    if (keys.length !== 1) return value;
    const tagged = value as Record<string, unknown>;
    if ("$date" in tagged) return new Date(tagged.$date as number);
    if ("$map" in tagged) return new Map(tagged.$map as [unknown, unknown][]);
    if ("$set" in tagged) return new Set(tagged.$set as unknown[]);
    if ("$bigint" in tagged) return BigInt(tagged.$bigint as string);
    return value;
  }) as T;
}

/** Runs after the response when inside a request, so saving never slows the page. */
function inBackground(task: () => Promise<unknown>) {
  const run = () => task().catch((error: unknown) => console.warn("[cache] write failed:", error));
  try {
    after(run);
  } catch {
    void run();
  }
}

/**
 * Wraps a read so its result is kept in Redis for `ttl` seconds, keyed by `name` and the
 * arguments. Arguments must be plain data (strings, numbers, dates, plain objects).
 */
export function cached<A extends unknown[], R>(
  name: string,
  read: (...args: A) => Promise<R>,
  { tags, ttl }: { tags: CacheTag[]; ttl: number },
): (...args: A) => Promise<R> {
  return async (...args) => {
    if (!redis) return read(...args);
    const key = `${PREFIX}${name}:${createHash("sha1").update(encode(args)).digest("base64url").slice(0, 16)}`;

    try {
      const hit = await redis.get<string>(key);
      if (hit != null) return decode<R>(hit);
    } catch (error) {
      console.warn("[cache] read failed:", error);
    }

    const value = await read(...args);
    const text = encode(value);
    if (text !== undefined && text.length <= MAX_BYTES) {
      inBackground(async () => {
        const pipeline = redis.pipeline();
        pipeline.set(key, text, { ex: ttl });
        for (const tag of tags) {
          pipeline.sadd(tagKey(tag), key);
          pipeline.expire(tagKey(tag), TAG_LIST_TTL);
        }
        await pipeline.exec();
      });
    }
    return value;
  };
}

/** Drops every cached read that depends on any of these tags. Never throws. */
export async function invalidate(...tags: CacheTag[]) {
  if (!redis || !tags.length) return;
  try {
    const lists = tags.map(tagKey);
    const keys = (await Promise.all(lists.map((list) => redis.smembers(list)))).flat();
    const pipeline = redis.pipeline();
    for (let i = 0; i < keys.length; i += 500) pipeline.del(...keys.slice(i, i + 500));
    pipeline.del(...lists);
    await pipeline.exec();
  } catch (error) {
    console.warn("[cache] invalidate failed:", error);
  }
}
