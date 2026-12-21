import { prisma } from "@/lib/prisma";
import { shiftStoreDay, type StoreRange } from "@/lib/stores/range";

/** Sign-ups on one India day. */
export type AppUserDay = {
  date: string;
  android: number;
  ios: number;
  /** No device id in the CMS, so the platform is unknown. */
  unknown: number;
  total: number;
  referred: number;
};

export type AppUserTotals = Omit<AppUserDay, "date">;

const emptyTotals = (): AppUserTotals => ({ android: 0, ios: 0, unknown: 0, total: 0, referred: 0 });

function addUp(days: AppUserDay[]) {
  const t = emptyTotals();
  for (const d of days) {
    t.android += d.android;
    t.ios += d.ios;
    t.unknown += d.unknown;
    t.total += d.total;
    t.referred += d.referred;
  }
  return t;
}

type Row = { day: string; android: number; ios: number; unknown: number; total: number; referred: number };

/** Sign-ups per India day from `from` to `to` (inclusive), only days that have any. */
async function signupsByDay(from: string, to: string) {
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
      count(*) FILTER (WHERE u."platform" = 'ANDROID')::int AS android,
      count(*) FILTER (WHERE u."platform" = 'IOS')::int AS ios,
      count(*) FILTER (WHERE u."platform" IS NULL OR u."platform" NOT IN ('IOS', 'ANDROID'))::int AS unknown,
      count(*)::int AS total,
      count(*) FILTER (WHERE u."referralCode" IS NOT NULL)::int AS referred
    FROM "AppUser" u
    CROSS JOIN LATERAL (SELECT ((u."joinedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date AS day) d
    WHERE d.day BETWEEN ${from}::date AND ${to}::date
    GROUP BY d.day
    ORDER BY d.day`;
  return new Map(rows.map(({ day, ...r }) => [day, r]));
}

export type AppUserStats = {
  /** Every day of the range from the first sign-up on, oldest first (days without sign-ups are 0). */
  days: AppUserDay[];
  totals: AppUserTotals;
  previous: AppUserTotals;
  /** All saved users, any date. */
  saved: number;
  /** Newest sign-up saved. */
  latestJoinedAt: Date | null;
};

export async function getAppUserStats(range: StoreRange): Promise<AppUserStats> {
  const [current, prev, summary] = await Promise.all([
    signupsByDay(range.from, range.to),
    signupsByDay(range.prevFrom, range.prevTo),
    prisma.appUser.aggregate({ _count: true, _min: { joinedAt: true }, _max: { joinedAt: true } }),
  ]);

  // Long ranges would start with months of empty days before the app launched.
  const first = summary._min.joinedAt?.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const start = first && first > range.from ? first : range.from;
  const days: AppUserDay[] = [];
  for (let day = start; day <= range.to; day = shiftStoreDay(day, 1)) {
    days.push({ date: day, ...(current.get(day) ?? emptyTotals()) });
  }

  return {
    days,
    totals: addUp(days),
    previous: addUp([...prev.entries()].map(([date, r]) => ({ date, ...r }))),
    saved: summary._count,
    latestJoinedAt: summary._max.joinedAt,
  };
}

/**
 * New app accounts per India day for the Ads Overview's "App installs" column. Days outside the
 * saved data (before the first sign-up, after the newest) are left out, so the page can show
 * "—" for them instead of 0.
 */
export async function getAppInstallsByDay(from: string, to: string) {
  const [byDay, summary] = await Promise.all([
    signupsByDay(from, to),
    prisma.appUser.aggregate({ _min: { joinedAt: true }, _max: { joinedAt: true } }),
  ]);
  const india = (d: Date | null) => d?.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const first = india(summary._min.joinedAt);
  const last = india(summary._max.joinedAt);
  /** Per day: all new accounts, and those that entered no referral code. */
  const out = new Map<string, { total: number; withoutReferral: number }>();
  if (!first || !last) return out;
  for (let day = first > from ? first : from; day <= to && day <= last; day = shiftStoreDay(day, 1)) {
    const d = byDay.get(day);
    out.set(day, { total: d?.total ?? 0, withoutReferral: d ? d.total - d.referred : 0 });
  }
  return out;
}
