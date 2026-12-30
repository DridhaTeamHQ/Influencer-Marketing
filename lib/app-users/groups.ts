import { prisma } from "@/lib/prisma";

type Counts = { total: number; android: number; ios: number; referred: number };
/** `start`: the week's Monday or the first of the month. */
export type SignupPeriod = Counts & { start: string };
export type SignupCode = Omit<Counts, "referred"> & {
  code: string;
  /** The influencer with this code, if there is one. */
  influencer: string | null;
  /** India days. */
  first: string;
  last: string;
};

/** App users who joined from `from` to `to` (India days, inclusive), per week, month and referral code. */
export async function getSignupGroups({ from, to }: { from: string; to: string }) {
  const periods = (unit: "week" | "month") => prisma.$queryRaw<SignupPeriod[]>`
    SELECT to_char(date_trunc(${unit}, d.day), 'YYYY-MM-DD') AS start,
      count(*)::int AS total,
      count(*) FILTER (WHERE u."platform" = 'ANDROID')::int AS android,
      count(*) FILTER (WHERE u."platform" = 'IOS')::int AS ios,
      count(*) FILTER (WHERE u."referralCode" IS NOT NULL)::int AS referred
    FROM "AppUser" u
    CROSS JOIN LATERAL (SELECT ((u."joinedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date AS day) d
    WHERE d.day BETWEEN ${from}::date AND ${to}::date
    GROUP BY 1
    ORDER BY 1 DESC`;
  const [weeks, months, codes] = await Promise.all([
    periods("week"),
    periods("month"),
    prisma.$queryRaw<SignupCode[]>`
      SELECT u."referralCode" AS code, min(i.name) AS influencer,
        count(*)::int AS total,
        count(*) FILTER (WHERE u."platform" = 'ANDROID')::int AS android,
        count(*) FILTER (WHERE u."platform" = 'IOS')::int AS ios,
        to_char(min(d.day), 'YYYY-MM-DD') AS first,
        to_char(max(d.day), 'YYYY-MM-DD') AS last
      FROM "AppUser" u
      CROSS JOIN LATERAL (SELECT ((u."joinedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date AS day) d
      LEFT JOIN "Influencer" i ON i."referralCode" = u."referralCode"
      WHERE u."referralCode" IS NOT NULL AND d.day BETWEEN ${from}::date AND ${to}::date
      GROUP BY 1
      ORDER BY total DESC, code`,
  ]);
  return { weeks, months, codes };
}
