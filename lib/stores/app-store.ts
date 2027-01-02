import { createSign } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { prisma } from "@/lib/prisma";
import {
  APPLE_REFERRER_REPORTS,
  RETENTION_REPORTS,
  b64url,
  daysAgo,
  dbDate,
  mapLimit,
  mergeRows,
  missingEnv,
  readPrivateKey,
  type StatRow,
} from "@/lib/stores/shared";

/**
 * Copies App Store numbers into the StoreStat table, read with an App Store Connect API key:
 * - daily Sales reports (report "apple_sales", by country): first-time downloads and re-downloads,
 *   available the next day and kept by Apple for a year,
 * - the "App Store Installation and Deletion" Analytics report (report "apple_analytics"): installs,
 *   re-downloads and deletions by source type, source and campaign, and by country. Apple starts
 *   producing it a day or two after we first ask for it (we ask automatically).
 */

const STORE = "APP_STORE" as const;

const REQUIRED_ENV = [
  "APP_STORE_CONNECT_ISSUER_ID",
  "APP_STORE_CONNECT_KEY_ID",
  "APP_STORE_CONNECT_PRIVATE_KEY",
  "APP_STORE_APP_ID",
  "APP_STORE_VENDOR_NUMBER",
];

export const appStoreMissingEnv = () => missingEnv(REQUIRED_ENV);

const API = "https://api.appstoreconnect.apple.com";

/** Sales report product types: first-time downloads and re-downloads (iPhone, iPad, Mac, universal, App Clips…). */
const DOWNLOAD_TYPES = new Set(["1", "1F", "1T", "1E", "1EP", "1EU"]);
const REDOWNLOAD_TYPES = new Set(["3", "3F", "3T"]);

const DELETIONS_REPORT = "App Store Installation and Deletion Standard";

/** How far back Sales reports are copied, and how many days one sync fetches at most. */
const SALES_HISTORY_DAYS = 365;
const SALES_DAYS_PER_SYNC = 120;

/** A day is read again until it has been read this long after it began: Apple can publish or correct it late. */
const SALES_FINAL_AFTER_MS = 5 * 86_400_000;

const appId = () => process.env.APP_STORE_APP_ID!.trim();

let token: { value: string; expires: number } | null = null;

/** Signed API token (ES256), reused until shortly before it expires. */
function apiToken() {
  if (token && token.expires > Date.now() + 60_000) return token.value;

  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(
    JSON.stringify({ alg: "ES256", kid: process.env.APP_STORE_CONNECT_KEY_ID!.trim(), typ: "JWT" }),
  )}.${b64url(
    JSON.stringify({
      iss: process.env.APP_STORE_CONNECT_ISSUER_ID!.trim(),
      iat: now,
      exp: now + 15 * 60,
      aud: "appstoreconnect-v1",
    }),
  )}`;
  const signature = createSign("SHA256")
    .update(unsigned)
    .sign({ key: readPrivateKey("APP_STORE_CONNECT_PRIVATE_KEY"), dsaEncoding: "ieee-p1363" })
    .toString("base64url");

  token = { value: `${unsigned}.${signature}`, expires: (now + 15 * 60) * 1000 };
  return token.value;
}

async function appleFetch(path: string, init: RequestInit = {}) {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${apiToken()}`, "Content-Type": "application/json", ...init.headers },
    cache: "no-store",
  });
  if (!res.ok && res.status !== 404) {
    const body = await res.json().catch(() => null);
    const detail = body?.errors?.[0]?.detail ?? body?.errors?.[0]?.title ?? res.statusText;
    throw new Error(`App Store Connect ${res.status}: ${detail}`);
  }
  return res;
}

function parseTsv(text: string) {
  const [header, ...lines] = text.split(/\r?\n/).filter(Boolean);
  if (!header) return [];
  const keys = header.split("\t").map((k) => k.trim());
  return lines.map((line) => {
    const cells = line.split("\t");
    return Object.fromEntries(keys.map((key, i) => [key, cells[i]?.trim() ?? ""]));
  });
}

/** Every page of a list endpoint. */
async function allPages<T>(path: string) {
  const items: T[] = [];
  let next: string | undefined = path;
  while (next) {
    const res = await appleFetch(next);
    if (res.status === 404) break;
    const body: { data: T[]; links?: { next?: string } } = await res.json();
    items.push(...body.data);
    next = body.links?.next;
  }
  return items;
}

/** One day's Sales report as rows by country: empty when the day had no downloads, null when it isn't out yet. */
async function salesRows(date: string): Promise<StatRow[] | null> {
  const params = new URLSearchParams({
    "filter[frequency]": "DAILY",
    "filter[reportDate]": date,
    "filter[reportSubType]": "SUMMARY",
    "filter[reportType]": "SALES",
    "filter[vendorNumber]": process.env.APP_STORE_VENDOR_NUMBER!.trim(),
    "filter[version]": "1_1",
  });
  const res = await appleFetch(`/v1/salesReports?${params}`, { headers: { Accept: "application/a-gzip" } });
  // Apple answers 404 both for a day without sales and for a report that isn't out yet; only its text tells them apart.
  if (res.status === 404) {
    const body = await res.json().catch(() => null);
    return /no sales/i.test(body?.errors?.[0]?.detail ?? "") ? [] : null;
  }

  const rows: StatRow[] = [];
  for (const row of parseTsv(gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8"))) {
    if (row["Apple Identifier"] !== appId()) continue;
    const type = row["Product Type Identifier"] ?? "";
    const units = Number(row["Units"]) || 0;
    if (!DOWNLOAD_TYPES.has(type) && !REDOWNLOAD_TYPES.has(type)) continue;
    rows.push({
      split: "COUNTRY",
      date,
      country: row["Country Code"] || "Unknown",
      downloads: DOWNLOAD_TYPES.has(type) ? units : 0,
      reinstalls: REDOWNLOAD_TYPES.has(type) ? units : 0,
    });
  }
  return rows;
}

const salesKey = (date: string) => `${STORE}:sales:${date}`;

async function syncSales() {
  const dates = Array.from({ length: SALES_HISTORY_DAYS }, (_, i) => daysAgo(i + 1));
  const synced = new Map(
    (await prisma.storeSync.findMany({ where: { key: { in: dates.map(salesKey) } } })).map((s) => [s.key, s.syncedAt]),
  );
  // Days we've never copied, plus days last read too soon to be final (at most once an hour).
  const todo = dates
    .filter((d) => {
      const readAt = synced.get(salesKey(d))?.getTime();
      if (readAt === undefined) return true;
      return readAt < dbDate(d).getTime() + SALES_FINAL_AFTER_MS && Date.now() - readAt > 3_600_000;
    })
    .slice(0, SALES_DAYS_PER_SYNC);

  await mapLimit(todo, 6, async (date) => {
    const rows = await salesRows(date);
    if (!rows) return; // Not out yet: ask again next time.
    await prisma.$transaction([
      prisma.storeStat.deleteMany({ where: { store: STORE, report: "apple_sales", date: dbDate(date) } }),
      prisma.storeStat.createMany({ data: mergeRows(STORE, "apple_sales", rows) }),
    ]);
    await prisma.storeSync.upsert({
      where: { key: salesKey(date) },
      create: { key: salesKey(date) },
      update: { error: null },
    });
  });
  return todo.length;
}

/** Install, re-download or delete, from the report's Event and Download Type columns. */
function analyticsNumbers(row: Record<string, string>) {
  const event = (row["Event"] ?? "").toLowerCase();
  const type = (row["Download Type"] ?? "").toLowerCase();
  const counts = Number(row["Counts"] ?? row["Count"]) || 0;
  const devices = Number(row["Unique Devices"]) || 0;
  if (event.includes("delete")) return { uninstalls: counts };
  if (event.includes("install") && /redownload|restore/.test(type)) return { reinstalls: counts, uniqueUsers: devices };
  if (event.includes("install") && type.includes("first")) return { downloads: counts, uniqueUsers: devices };
  return null; // updates
}

/** YYYY-MM-DD from the report's Date column (documented as YYYY-MM-DD; other formats are converted). */
function reportDay(value: string | undefined) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = Date.parse(`${value} UTC`);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString().slice(0, 10);
}

async function analyticsRows(instanceId: string) {
  const rows: StatRow[] = [];
  for (const row of await instanceRows(instanceId)) {
    const numbers = analyticsNumbers(row);
    const date = reportDay(row["Date"]);
    if (!numbers || !date) continue;
    rows.push(
      {
        split: "SOURCE",
        date,
        channel: row["Source Type"] ?? "",
        utmSource: row["Source Info"] ?? "",
        utmCampaign: row["Campaign"] ?? "",
        ...numbers,
      },
      { split: "COUNTRY", date, country: row["Territory"] ?? "", ...numbers },
    );
  }
  return rows;
}

/** Rows of every segment of one report instance (gzipped TSV files), for this app only. */
async function instanceRows(instanceId: string) {
  const segments = await allPages<{ attributes: { url: string } }>(`/v1/analyticsReportInstances/${instanceId}/segments`);
  const rows: Record<string, string>[] = [];
  for (const segment of segments) {
    const res = await fetch(segment.attributes.url, { cache: "no-store" });
    if (!res.ok) throw new Error(`Analytics report download failed (${res.status})`);
    for (const row of parseTsv(gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8"))) {
      if (!row["App Apple Identifier"] || row["App Apple Identifier"] === appId()) rows.push(row);
    }
  }
  return rows;
}

/** Downloads by the referring app (its bundle id) or website, as App Store Connect's "By App Referrer" shows them. */
async function referrerRows(instanceId: string) {
  const rows: StatRow[] = [];
  for (const row of await instanceRows(instanceId)) {
    const date = reportDay(row["Date"]);
    const counts = Number(row["Counts"]) || 0;
    if (!date || !counts) continue;
    const redownload = /redownload|restore/i.test(row["Download Type"] ?? "");
    rows.push({
      split: "SOURCE",
      date,
      channel: row["Source Type"] ?? "",
      utmSource: row["Source Info"] ?? "",
      utmCampaign: row["Campaign"] ?? "",
      ...(redownload ? { reinstalls: counts } : { downloads: counts }),
    });
  }
  return rows;
}

/**
 * Apple only fills an ONGOING request from the day it starts; a ONE_TIME_SNAPSHOT request adds the
 * history before that. We keep one of each, so every day can match the Analytics screen.
 */
const ACCESS_TYPES = ["ONE_TIME_SNAPSHOT", "ONGOING"] as const;

type ReportRequest = { id: string; attributes: { accessType: string; stoppedDueToInactivity?: boolean } };

const uniqueById = <T extends { id: string }>(items: T[]) => [...new Map(items.map((i) => [i.id, i])).values()];

/**
 * Records that a report file was copied. An upsert, because two syncs can overlap (the stores page
 * starts one in the background) and both copy the same new file.
 */
const markCopied = (key: string) => prisma.storeSync.upsert({ where: { key }, create: { key }, update: {} });

/**
 * The referrer report, daily and monthly. Apple drops small numbers for privacy per row, so its
 * monthly files lose much less than the daily ones; the stores page uses them for whole months.
 */
const REFERRER_REPORT = "App Downloads Detailed";

/** Copies every daily and monthly instance of the referrer report we haven't copied yet. */
async function syncReferrers(active: ReportRequest[]) {
  let copied = 0;
  for (const granularity of ["DAILY", "MONTHLY"] as const) {
    const report = APPLE_REFERRER_REPORTS[granularity];
    // Snapshot first, so the ongoing request's newer files win for days both cover.
    const instances: { id: string }[] = [];
    for (const request of active) {
      const reports = await allPages<{ id: string; attributes: { name: string } }>(
        `/v1/analyticsReportRequests/${request.id}/reports?filter[category]=COMMERCE`,
      );
      const found = reports.find((r) => r.attributes.name === REFERRER_REPORT);
      if (!found) continue;
      instances.push(
        ...(await allPages<{ id: string }>(`/v1/analyticsReports/${found.id}/instances?filter[granularity]=${granularity}&limit=200`)),
      );
    }
    const key = (id: string) => `${STORE}:referrer:${id}`;
    const done = new Set(
      (await prisma.storeSync.findMany({ where: { key: { in: instances.map((i) => key(i.id)) } } })).map((s) => s.key),
    );
    for (const instance of uniqueById(instances).filter((i) => !done.has(key(i.id)))) {
      const rows = await referrerRows(instance.id);
      const dates = [...new Set(rows.map((r) => r.date))].map(dbDate);
      await prisma.$transaction([
        prisma.storeStat.deleteMany({ where: { store: STORE, report, date: { in: dates } } }),
        prisma.storeStat.createMany({ data: mergeRows(STORE, report, rows), skipDuplicates: true }),
      ]);
      await markCopied(key(instance.id));
      copied++;
    }
  }
  return copied;
}

type SessionInstance = { id: string; attributes: { processingDate: string } };

/** Apple reissues recent dates. Replace each day with its latest breakdown, including reported days with no matches. */
async function syncRetention(instances: SessionInstance[]) {
  // Reprocess older Day 7-only instances once to backfill Day 15.
  const key = (id: string) => `${STORE}:day7-15:${id}`;
  const done = new Set((await prisma.storeSync.findMany({
    where: { key: { in: instances.map((i) => key(i.id)) } }, select: { key: true },
  })).map((s) => s.key));
  const pending = uniqueById(instances).filter((i) => !done.has(key(i.id)))
    .sort((a, b) => a.attributes.processingDate.localeCompare(b.attributes.processingDate));
  if (!pending.length) return 0;
  const batches = await mapLimit(pending, 4, async ({ id }) => {
    const days = new Map<string, { 7: number; 15: number }>();
    for (const row of await instanceRows(id)) {
      const day = reportDay(row.Date);
      if (!day) continue;
      const download = reportDay(row["App Download Date"]);
      const age = download && (Date.parse(day) - Date.parse(download)) / 86_400_000;
      const counts = days.get(day) ?? { 7: 0, 15: 0 };
      if (age === 7 || age === 15) counts[age] += Number(row["Unique Devices"]);
      days.set(day, counts);
    }
    return [...days];
  });
  const days = [...new Map(batches.flat())];
  const data = days.flatMap(([day, counts]) => ([7, 15] as const).map((age) => ({
    store: STORE, report: RETENTION_REPORTS[age], split: "TOTAL" as const, date: dbDate(day), uniqueUsers: counts[age],
  })));
  await prisma.$transaction([
    prisma.storeStat.deleteMany({ where: { store: STORE, report: { in: Object.values(RETENTION_REPORTS) }, date: { in: days.map(([day]) => dbDate(day)) } } }),
    prisma.storeStat.createMany({ data, skipDuplicates: true }),
    prisma.storeSync.createMany({ data: pending.map((i) => ({ key: key(i.id) })), skipDuplicates: true }),
  ]);
  return pending.length;
}

/** Makes sure Apple produces Analytics reports, then copies every daily instance we haven't copied yet. */
async function syncAnalytics() {
  const requests = await allPages<ReportRequest>(`/v1/apps/${appId()}/analyticsReportRequests`);

  const active: ReportRequest[] = [];
  for (const accessType of ACCESS_TYPES) {
    const request = requests.find((r) => r.attributes.accessType === accessType && !r.attributes.stoppedDueToInactivity);
    if (request) active.push(request);
    else {
      await appleFetch("/v1/analyticsReportRequests", {
        method: "POST",
        body: JSON.stringify({
          data: {
            type: "analyticsReportRequests",
            attributes: { accessType },
            relationships: { app: { data: { type: "apps", id: appId() } } },
          },
        }),
      });
    }
  }

  // Snapshot first, so the ongoing request's newer files win for days both cover.
  const instances: { id: string }[] = [];
  const sessions: SessionInstance[] = [];
  for (const request of active) {
    const reports = await allPages<{ id: string; attributes: { name: string } }>(
      `/v1/analyticsReportRequests/${request.id}/reports?filter[category]=APP_USAGE`,
    );
    const sessionReport = reports.find((r) => r.attributes.name === "App Sessions Standard");
    if (sessionReport) {
      sessions.push(...await allPages<SessionInstance>(`/v1/analyticsReports/${sessionReport.id}/instances?filter[granularity]=DAILY&limit=200`));
    }
    const report = reports.find((r) => r.attributes.name === DELETIONS_REPORT);
    if (!report) continue;
    instances.push(
      ...(await allPages<{ id: string }>(`/v1/analyticsReports/${report.id}/instances?filter[granularity]=DAILY&limit=200`)),
    );
  }
  const key = (id: string) => `${STORE}:analytics:${id}`;
  const done = new Set(
    (await prisma.storeSync.findMany({ where: { key: { in: instances.map((i) => key(i.id)) } } })).map((s) => s.key),
  );
  const todo = uniqueById(instances).filter((i) => !done.has(key(i.id)));

  for (const instance of todo) {
    const rows = await analyticsRows(instance.id);
    const dates = [...new Set(rows.map((r) => r.date))].map(dbDate);
    await prisma.$transaction([
      prisma.storeStat.deleteMany({ where: { store: STORE, report: "apple_analytics", date: { in: dates } } }),
      prisma.storeStat.createMany({ data: mergeRows(STORE, "apple_analytics", rows), skipDuplicates: true }),
    ]);
    await markCopied(key(instance.id));
  }
  return todo.length + (await syncReferrers(active)) + (await syncRetention(sessions));
}

/** Copies new Sales and Analytics reports. Throws on failure. */
export async function syncAppStore() {
  const [salesDays, analyticsInstances] = await Promise.all([syncSales(), syncAnalytics()]);
  return { salesDays, analyticsInstances };
}

/** The newest written reviews, from every country. Who wrote them isn't kept. */
export async function readAppStoreReviews(limit: number) {
  const res = await appleFetch(`/v1/apps/${appId()}/customerReviews?sort=-createdDate&limit=${limit}`);
  if (res.status === 404) return [];
  const body = (await res.json()) as {
    data?: { id: string; attributes: { rating: number; title: string | null; body: string | null; createdDate: string } }[];
  };
  return (body.data ?? []).map(({ id, attributes: a }) => ({
    id,
    stars: a.rating,
    date: new Date(a.createdDate).toISOString(),
    title: a.title,
    text: a.body ?? "",
  }));
}
