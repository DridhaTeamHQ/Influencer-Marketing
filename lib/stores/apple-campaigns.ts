import { prisma } from "@/lib/prisma";
import { APPLE_CAMPAIGN_CSV_REPORT, APPLE_REFERRER_REPORTS, dbDate, isoDay } from "@/lib/stores/shared";

/**
 * App Store downloads by campaign (the ct= value in an App Store link). Three sources, best first:
 * - Uploaded App Store Connect exports (APPLE_CAMPAIGN_CSV_REPORT), exact. A Campaigns page export
 *   covers every campaign for its day and is saved with an empty-named marker row, so a campaign it
 *   doesn't list had 0 that day. A Metrics export covers the campaigns in it, every day (0s included).
 * - Apple's App Downloads report, monthly file: leaves out fewer small numbers than the daily files.
 * - The same report's daily files: leave out campaigns with only a few downloads a day.
 * For each campaign and day an upload wins when it covers it. Whole months no upload touches use the
 * monthly file; other days the daily files. Untagged installs ("No campaign") always come from
 * Apple's report, since the exports only list campaigns.
 */

export type CampaignRow = { date: string; campaign: string; downloads: number; reinstalls: number };

const monthOf = (day: string) => `${day.slice(0, 7)}-01`;
const monthEnd = (month: string) => {
  const d = new Date(`${month}T00:00:00Z`);
  return isoDay(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
};
const nextDay = (day: string) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000));
/** Campaign names compare case-insensitively, as App Store Connect shows them. */
const key = (campaign: string) => campaign.trim().toLowerCase();
const pair = (campaign: string, day: string) => `${key(campaign)}\u0000${day}`;

const SELECT = { date: true, utmCampaign: true, downloads: true, reinstalls: true } as const;

/** Which campaign days the uploads cover: whole days (Campaigns page exports) and campaign + day pairs. */
function uploadCoverage(uploads: { date: Date; utmCampaign: string }[]) {
  const wholeDays = new Set<string>();
  const pairs = new Set<string>();
  for (const r of uploads) {
    if (r.utmCampaign === "") wholeDays.add(isoDay(r.date));
    else pairs.add(pair(r.utmCampaign, isoDay(r.date)));
  }
  const wholeMonths = new Set([...wholeDays].map(monthOf));
  const pairMonths = new Set([...pairs].map((p) => p.slice(0, -10) + monthOf(p.slice(-10))));
  return {
    /** An upload has this campaign's number for this day. Never for untagged installs. */
    day: (campaign: string, day: string) => campaign !== "" && (wholeDays.has(day) || pairs.has(pair(campaign, day))),
    /** An upload covers this campaign on some day of this month. */
    month: (campaign: string, month: string) =>
      campaign !== "" && (wholeMonths.has(month) || pairMonths.has(pair(campaign, month))),
  };
}

/**
 * Every campaign's rows between `from` and `to` (all time when left out). `daily` skips monthly
 * files, for numbers per day: a monthly file can't be split into days.
 */
export async function appleCampaignRows({ from, to, daily = false }: { from?: string; to?: string; daily?: boolean } = {}) {
  const between = (start?: string) =>
    start || to ? { date: { ...(start && { gte: dbDate(start) }), ...(to && { lte: dbDate(to) }) } } : {};
  const query = (report: string, start?: string) =>
    prisma.storeStat.findMany({ where: { store: "APP_STORE", report, split: "SOURCE", ...between(start) }, select: SELECT });

  const [uploads, dailyRows, monthly] = await Promise.all([
    query(APPLE_CAMPAIGN_CSV_REPORT, from),
    query(APPLE_REFERRER_REPORTS.DAILY, from),
    daily ? Promise.resolve([]) : query(APPLE_REFERRER_REPORTS.MONTHLY, from && monthOf(from)),
  ]);
  const toRow = (r: (typeof uploads)[number]): CampaignRow => ({
    date: isoDay(r.date),
    campaign: r.utmCampaign,
    downloads: r.downloads,
    reinstalls: r.reinstalls,
  });

  const covered = uploadCoverage(uploads);
  // Monthly files exist only for finished months, dated the 1st.
  const fullMonths = new Set(
    monthly.map((r) => isoDay(r.date)).filter((m) => (!from || m >= from) && (!to || monthEnd(m) <= to)),
  );
  // A campaign's whole month comes from the monthly file unless an upload covers it in that month.
  const fromMonthly = (campaign: string, month: string) => fullMonths.has(month) && !covered.month(campaign, month);

  const rows = [
    ...uploads.filter((r) => r.utmCampaign !== "").map(toRow),
    ...monthly.filter((r) => fromMonthly(r.utmCampaign, isoDay(r.date))).map(toRow),
    ...dailyRows.map(toRow).filter((r) => !fromMonthly(r.campaign, monthOf(r.date)) && !covered.day(r.campaign, r.date)),
  ];

  // Where uploads cover only part of a campaign's month, the uploaded days are exact and the rest
  // come from the daily files, which can miss what the monthly file has. The monthly file is a
  // floor for the month, so top the month up to it.
  const monthTotals = new Map<string, number>();
  for (const r of rows) {
    if (r.campaign === "" || !fullMonths.has(monthOf(r.date))) continue;
    const k = pair(r.campaign, monthOf(r.date));
    monthTotals.set(k, (monthTotals.get(k) ?? 0) + r.downloads + r.reinstalls);
  }
  for (const m of monthly) {
    const month = isoDay(m.date);
    if (m.utmCampaign === "" || !fullMonths.has(month) || fromMonthly(m.utmCampaign, month)) continue;
    const missing = m.downloads + m.reinstalls - (monthTotals.get(pair(m.utmCampaign, month)) ?? 0);
    if (missing > 0) rows.push({ date: month, campaign: m.utmCampaign, downloads: missing, reinstalls: 0 });
  }
  return rows;
}

/** One campaign's App Store installs on a day, and whether an upload made the number exact. */
export type CampaignDay = { installs: number; exact: boolean };

/**
 * One campaign's App Store installs per day from `from` to `to`, counted like App Store Connect's
 * "Total Downloads" (first-time downloads + re-downloads):
 * - days an upload covers for this campaign are exact (0 on a Campaigns page day that doesn't list it),
 * - other days within Apple's daily App Downloads report come from it. It leaves out campaigns with
 *   only a few downloads that day, so it can show less than App Store Connect (often 0),
 * - days neither covers are missing from the map: unknown, not 0.
 * `known` says whether any number exists for the campaign: an upload covers a day, or Apple's
 * report named it. Without either, the report's zeros only mean "too small to name".
 */
export async function appleCampaignDays(campaign: string, from: string, to: string) {
  const days = new Map<string, CampaignDay>();
  const name = campaign.trim();
  if (!name || from > to) return { days, known: false };

  const inRange = { gte: dbDate(from), lte: dbDate(to) };
  const isCampaign = { equals: name, mode: "insensitive" } as const;
  const [uploads, report, span] = await Promise.all([
    // This campaign's uploaded rows, and the whole-day markers of Campaigns page uploads.
    prisma.storeStat.findMany({
      where: { store: "APP_STORE", report: APPLE_CAMPAIGN_CSV_REPORT, date: inRange, OR: [{ utmCampaign: "" }, { utmCampaign: isCampaign }] },
      select: SELECT,
    }),
    prisma.storeStat.findMany({
      where: { store: "APP_STORE", report: APPLE_REFERRER_REPORTS.DAILY, split: "SOURCE", date: inRange, utmCampaign: isCampaign },
      select: SELECT,
    }),
    // The days Apple's daily report covers: from its first file to its latest.
    prisma.storeStat.aggregate({
      where: { store: "APP_STORE", report: APPLE_REFERRER_REPORTS.DAILY },
      _min: { date: true },
      _max: { date: true },
    }),
  ]);

  const add = (map: Map<string, number>, r: (typeof report)[number]) =>
    map.set(isoDay(r.date), (map.get(isoDay(r.date)) ?? 0) + r.downloads + r.reinstalls);
  const wholeDays = new Set(uploads.filter((r) => r.utmCampaign === "").map((r) => isoDay(r.date)));
  const fromUpload = new Map<string, number>();
  for (const r of uploads) if (r.utmCampaign !== "") add(fromUpload, r);
  const fromReport = new Map<string, number>();
  for (const r of report) add(fromReport, r);
  const reportFrom = span._min.date ? isoDay(span._min.date) : null;
  const reportTo = span._max.date ? isoDay(span._max.date) : null;

  for (let day = from; day <= to; day = nextDay(day)) {
    if (fromUpload.has(day)) days.set(day, { installs: fromUpload.get(day)!, exact: true });
    else if (wholeDays.has(day)) days.set(day, { installs: 0, exact: true });
    else if (reportFrom && reportTo && day >= reportFrom && day <= reportTo) {
      days.set(day, { installs: fromReport.get(day) ?? 0, exact: false });
    }
  }
  return { days, known: fromUpload.size > 0 || wholeDays.size > 0 || report.length > 0 };
}

/** Days with any upload between `from` and `to` (for some or all campaigns). */
export async function appleCampaignCsvDays(from: string, to: string) {
  const rows = await prisma.storeStat.findMany({
    where: { store: "APP_STORE", report: APPLE_CAMPAIGN_CSV_REPORT, date: { gte: dbDate(from), lte: dbDate(to) } },
    distinct: ["date"],
    select: { date: true },
  });
  return rows.map((r) => isoDay(r.date));
}
