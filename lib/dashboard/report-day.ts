/** A new dashboard day starts at 06:00 UTC (11:30 IST), after the morning syncs. */
export const DAY_MS = 86_400_000;
export const reportStart = (day: string) => Date.parse(day + "T06:00:00Z");
export function dashboardDay(now = Date.now()) {
  return new Date(now - 6 * 3_600_000).toISOString().slice(0, 10);
}
