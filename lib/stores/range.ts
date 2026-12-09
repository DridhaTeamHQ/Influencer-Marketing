import { isoDay } from "@/lib/stores/shared";

/**
 * Quick ranges. Reports lag a day, so by default they end yesterday; a page can push that
 * back (see StoreRangeOptions), except for ranges with their own `endLagDays`.
 */
export const STORE_RANGES: Record<
  "7d" | "30d" | "90d" | "180d" | "365d" | "all" | "current",
  { days: number | null; label: string; endLagDays?: number }
> = {
  "7d": { days: 7, label: "Week" },
  "30d": { days: 30, label: "Month" },
  "90d": { days: 90, label: "3 months" },
  "180d": { days: 180, label: "6 months" },
  "365d": { days: 365, label: "1 year" },
  /** From ALL_TIME_FROM; `days` is worked out from it. */
  all: { days: null, label: "All time" },
  /** All time up to the latest synced day (yesterday), even where the page holds days back. */
  current: { days: null, label: "Current", endLagDays: 1 },
};

/** The quick ranges the store and social pages offer. */
export const STORE_PAGE_RANGE_KEYS = ["7d", "30d", "90d", "180d", "365d", "all"] as const;

/** Where "All time" starts: before 2026 our stores and social accounts have (almost) no data. */
export const ALL_TIME_FROM = "2026-01-01";

export type StoreRangeKey = keyof typeof STORE_RANGES;

export type StoreRange = {
  key: StoreRangeKey | "custom";
  /** Inclusive YYYY-MM-DD dates. */
  from: string;
  to: string;
  days: number;
  /** The same number of days just before, for the change badges. */
  prevFrom: string;
  prevTo: string;
};

const MAX_CUSTOM_DAYS = 366;
const DAY = 86_400_000;
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const shiftStoreDay = (day: string, by: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY));

export type StoreRangeOptions = {
  /** Quick range used when the URL names none. */
  defaultKey?: StoreRangeKey;
  /** Quick ranges end this many days before today. */
  endLagDays?: number;
};

/**
 * Ads: "All time" ends 4 days back because Google Play installs land up to 4 days late and
 * days without them would skew cost per install. "Current" runs up to yesterday.
 */
export const ADS_RANGE_KEYS = ["all", "current"] as const satisfies readonly StoreRangeKey[];
/** Ads names say where each range stops, since both start at ALL_TIME_FROM. */
export const ADS_RANGE_LABELS: Partial<Record<StoreRangeKey, { label: string; title: string }>> = {
  all: { label: "With installs", title: "Up to the last day Google Play has installs for (4 days ago)" },
  current: { label: "Till yesterday", title: "Up to yesterday; the last few days have no Google Play installs yet" },
};
export const ADS_RANGE_OPTIONS: StoreRangeOptions = { defaultKey: "all", endLagDays: 4 };

/** `?range=30d`, or `?from=2026-09-01&to=2026-09-30` for a custom range. Defaults to the last 30 days. */
export function parseStoreRange(
  params: Record<string, string | string[] | undefined>,
  today?: string,
  { defaultKey = "30d", endLagDays = 1 }: StoreRangeOptions = {},
): StoreRange {
  let key: StoreRange["key"] = defaultKey;
  let from: string;
  let to: string;

  if (isDay(params.from) && isDay(params.to)) {
    key = "custom";
    [from, to] = params.from <= params.to ? [params.from, params.to] : [params.to, params.from];
    if (Date.parse(to) - Date.parse(from) >= MAX_CUSTOM_DAYS * DAY) from = shiftStoreDay(to, -(MAX_CUSTOM_DAYS - 1));
  } else {
    if (typeof params.range === "string" && params.range in STORE_RANGES) key = params.range as StoreRangeKey;
    const current = today ?? isoDay(new Date());
    const quick = STORE_RANGES[key as StoreRangeKey];
    to = shiftStoreDay(current, -(quick.endLagDays ?? endLagDays));
    const quickDays = quick.days;
    from = quickDays === null ? ALL_TIME_FROM : shiftStoreDay(to, -(quickDays - 1));
  }

  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
  return { key, from, to, days, prevFrom: shiftStoreDay(from, -days), prevTo: shiftStoreDay(from, -1) };
}

/** Every date in the range, oldest first. */
export function rangeDays(range: Pick<StoreRange, "from" | "days">) {
  return Array.from({ length: range.days }, (_, i) => shiftStoreDay(range.from, i));
}
