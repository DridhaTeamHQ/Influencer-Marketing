import { prisma } from "@/lib/prisma";
import { shiftStoreDay } from "@/lib/stores/range";
import { RETENTION_REPORTS, dbDate, isoDay } from "@/lib/stores/shared";

// The day of return and the number of calendar days being summed are independent.
export async function getRetentionWindows(store: "GOOGLE_PLAY" | "APP_STORE", through: string, day: keyof typeof RETENTION_REPORTS) {
  const rows = await prisma.storeStat.findMany({
    where: { store, report: RETENTION_REPORTS[day], split: "TOTAL", date: { lte: dbDate(through) } },
    select: { date: true, uniqueUsers: true, channel: true },
    orderBy: { date: "desc" },
    take: 15,
  });
  return { 7: summarize(rows, 7), 15: summarize(rows, 15) };
}

function summarize(rows: { date: Date; uniqueUsers: number; channel: string }[], length: 7 | 15) {
  if (!rows.length) return null;
  const end = isoDay(rows[0].date);
  const start = shiftStoreDay(end, 1 - length);
  const week = rows.filter((r) => isoDay(r.date) >= start);
  return {
    start, end, length, days: week.length,
    devices: week.reduce((sum, r) => sum + r.uniqueUsers, 0),
    chartEstimate: week.some((r) => r.channel === "Play Console chart"),
  };
}
