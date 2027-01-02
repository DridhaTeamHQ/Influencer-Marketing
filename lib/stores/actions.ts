"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { AppStore } from "@/lib/generated/prisma/enums";
import { routes } from "@/lib/routes";
import { requireSection } from "@/lib/session";
import { APPLE_CAMPAIGN_CSV_REPORT, APPLE_DELETIONS_TOTAL_REPORT, APPLE_REFERRER_REPORTS, PLAY_UTM_REPORTS, dbDate, errorMessage } from "@/lib/stores/shared";
import { PLAY_IMPORT_REPORT, deletionsLeftOut } from "@/lib/stores/stats";
import {
  PLAY_UTM_NOT_EXPORTED,
  decodeCsv,
  parseAppCampaignCsv,
  parseAppReferrerCsv,
  parseDailyCountCsv,
  parsePlayUtmCsv,
  parseReferralCodesCsv,
  parseRetentionCsv,
  type ParsedAppCampaigns,
  type ParsedPlayUtm,
  type PlayUtmKind,
} from "@/lib/stores/store-import";
import { runSync } from "@/lib/stores/sync";
import { invalidate } from "@/lib/cache";
import { RETENTION_REPORTS } from "@/lib/stores/shared";

/** Every action below belongs to the App Stores section. */
const requireStoreAccess = () => requireSection("stores");

/** Imported and typed-in numbers show on the stores page and the import page. */
async function refreshStorePages() {
  await invalidate("stores", "links");
  revalidatePath(routes.stores);
  revalidatePath(routes.storesImport);
}

/** "Sync now" on the stores page: copies new reports, then refreshes the page. */
export async function syncStoreNow(stores: AppStore[], path: string) {
  await requireStoreAccess();
  const valid = stores.filter((s) => s === "GOOGLE_PLAY" || s === "APP_STORE");
  const oidcToken = (await headers()).get("x-vercel-oidc-token");
  await Promise.all(valid.map((s) => runSync(s, oidcToken)));
  revalidatePath(path);
}

export type ImportState = { ok?: boolean; message?: string };

const MAX_BYTES = 2 * 1024 * 1024;

export async function importRetention(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireStoreAccess();
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size || file.size > MAX_BYTES) return { ok: false, message: "Choose a CSV up to 2 MB." };
  try {
    const { day, days } = parseRetentionCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
    const report = RETENTION_REPORTS[day];
    const data = days.map((r) => ({ ...r, date: dbDate(r.date), store: "GOOGLE_PLAY" as const, report, split: "TOTAL" as const }));
    await prisma.$transaction([
      prisma.storeStat.deleteMany({ where: { store: "GOOGLE_PLAY", report, date: { in: data.map((r) => r.date) } } }),
      prisma.storeStat.createMany({ data }),
    ]);
    revalidatePath(routes.dashboard);
    revalidatePath(routes.storesImport);
    return { ok: true, message: `Imported ${days.length} days of Play Store Day ${day} retention.` };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/**
 * Imports a Play Console "Users lost" export as daily uninstalls. Days in the file replace
 * earlier imports for those days; other days are kept.
 */
export async function importPlayUninstalls(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireStoreAccess();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose the CSV file to import." };
  if (file.size > MAX_BYTES) return { ok: false, message: "That file is too big for a Users lost export (max 2 MB)." };

  try {
    const { days, columns } = parseDailyCountCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
    await prisma.$transaction([
      prisma.storeStat.deleteMany({
        where: { store: "GOOGLE_PLAY", report: PLAY_IMPORT_REPORT, date: { in: days.map((d) => dbDate(d.date)) } },
      }),
      prisma.storeStat.createMany({
        data: days.map((d) => ({
          store: "GOOGLE_PLAY" as const,
          report: PLAY_IMPORT_REPORT,
          split: "TOTAL" as const,
          date: dbDate(d.date),
          uninstalls: d.count,
        })),
      }),
    ]);
    await refreshStorePages();
    const total = days.reduce((s, d) => s + d.count, 0);
    return {
      ok: true,
      message: `Imported ${total.toLocaleString("en")} uninstalls over ${days.length} days (${days[0]!.date} to ${days.at(-1)!.date}) from ${columns.length === 1 ? `“${columns[0]}”` : `${columns.length} columns`}.`,
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/**
 * Imports App Store Connect's Total Downloads "By App Referrer" export. For the days in the file it
 * replaces the app referrer numbers from Apple's report, which leave out small numbers. Uploading
 * the same days again replaces them; other days are kept.
 */
export async function importAppReferrers(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireStoreAccess();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose the CSV file to import." };
  if (file.size > MAX_BYTES) return { ok: false, message: "That file is too big for an App Referrer export (max 2 MB)." };

  try {
    const { rows, referrers } = parseAppReferrerCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
    const days = [...new Set(rows.map((r) => r.date))];
    await prisma.$transaction([
      prisma.storeStat.deleteMany({
        where: { store: "APP_STORE", report: APPLE_REFERRER_REPORTS.CSV, date: { in: days.map(dbDate) } },
      }),
      prisma.storeStat.createMany({
        data: rows.map((r) => ({
          store: "APP_STORE" as const,
          report: APPLE_REFERRER_REPORTS.CSV,
          split: "SOURCE" as const,
          date: dbDate(r.date),
          channel: "App referrer",
          utmSource: r.referrer,
          downloads: r.count,
        })),
      }),
    ]);
    await refreshStorePages();
    const total = rows.reduce((s, r) => s + r.count, 0);
    return {
      ok: true,
      message: `Imported ${total.toLocaleString("en")} downloads from ${referrers.length} app${referrers.length === 1 ? "" : "s"} over ${days.length} days (${days[0]} to ${days.at(-1)}).`,
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

const fmtDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** At most this many campaign exports in one import (one file per day). */
const MAX_CAMPAIGN_FILES = 120;

/**
 * Imports App Store Connect campaign exports, one or many at once. A Campaigns page export is one
 * whole day (its Start Date and End Date say which) and replaces that day; a Metrics export replaces
 * only its campaigns on its days. Files covering several days in one total are refused, since they
 * can't be split. For what they cover, uploads replace Apple's report, which leaves out small campaigns.
 */
export async function importAppCampaigns(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireStoreAccess();
  const files = formData.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { ok: false, message: "Choose the CSV file(s) to import." };
  if (files.length > MAX_CAMPAIGN_FILES) return { ok: false, message: `Import at most ${MAX_CAMPAIGN_FILES} files at a time.` };
  const tooBig = files.find((f) => f.size > MAX_BYTES);
  if (tooBig) return { ok: false, message: `${tooBig.name} is too big for a campaigns export (max 2 MB).` };

  try {
    const parsed: ParsedAppCampaigns[] = [];
    for (const file of files) {
      try {
        parsed.push(parseAppCampaignCsv(decodeCsv(new Uint8Array(await file.arrayBuffer()))));
      } catch (error) {
        // Nothing is saved when any file is wrong, so a batch never lands half done.
        throw new Error(`${file.name}: ${errorMessage(error)} Nothing was imported.`);
      }
    }
    const days = [...new Set(parsed.flatMap((p) => p.days))].sort();
    const future = days.find((d) => dbDate(d).getTime() > Date.now());
    if (future) return { ok: false, message: `A file is dated ${future}, which hasn’t happened yet. Nothing was imported.` };

    // In file order, so a day or campaign in two files takes the numbers of the file picked last.
    await prisma.$transaction(
      parsed.flatMap((p) => {
        const where = { store: "APP_STORE" as const, report: APPLE_CAMPAIGN_CSV_REPORT, date: { in: p.days.map(dbDate) } };
        return [
          prisma.storeStat.deleteMany({
            where: p.complete
              ? where
              : { ...where, OR: p.campaigns.map((c) => ({ utmCampaign: { equals: c, mode: "insensitive" as const } })) },
          }),
          prisma.storeStat.createMany({
            data: p.rows.map((r) => ({
              store: "APP_STORE" as const,
              report: APPLE_CAMPAIGN_CSV_REPORT,
              split: "SOURCE" as const,
              date: dbDate(r.date),
              utmCampaign: r.campaign,
              downloads: r.count,
            })),
          }),
        ];
      }),
    );
    await refreshStorePages();

    const byName = new Map<string, number>();
    for (const r of parsed.flatMap((p) => p.rows)) if (r.campaign) byName.set(r.campaign, (byName.get(r.campaign) ?? 0) + r.count);
    const list = [...byName].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n.toLocaleString("en")}`);
    const span = days.length === 1 ? fmtDay(days[0]!) : `${days.length} days (${fmtDay(days[0]!)} – ${fmtDay(days.at(-1)!)})`;
    return { ok: true, message: `Imported ${span}: ${list.length ? list.join(", ") : "no campaign downloads"}.` };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

const UTM_FILES: { kind: PlayUtmKind; field: string; label: string }[] = [
  { kind: "source", field: "sourceFile", label: "UTM source" },
  { kind: "campaign", field: "campaignFile", label: "UTM campaign" },
];

/** "UTM source: 1,234 acquisitions, Nov 7 – Dec 4. Top: meta_ads 400, instagram 52, …" */
function utmSummary(label: string, parsed: ParsedPlayUtm) {
  const byName = new Map<string, number>();
  for (const r of parsed.rows) byName.set(r.name || "No tag", (byName.get(r.name || "No tag") ?? 0) + r.count);
  const total = [...byName.values()].reduce((s, n) => s + n, 0);
  const top = [...byName]
    .filter(([name, n]) => n > 0 && name !== PLAY_UTM_NOT_EXPORTED)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, n]) => `${name} ${n.toLocaleString("en")}`);
  const span = `${fmtDay(parsed.days[0]!)} – ${fmtDay(parsed.days.at(-1)!)}`;
  const missing = parsed.notExported
    ? ` ${parsed.notExported.toLocaleString("en")} belong to a ${label} you didn’t tick in Play Console, so they show as “${PLAY_UTM_NOT_EXPORTED}”: tick every one before exporting next time.`
    : "";
  return `${label}: ${total.toLocaleString("en")} acquisitions over ${parsed.days.length} days (${span}). Top: ${top.join(", ") || "none"}.${missing}`;
}

/**
 * Imports Play Console's Store listing acquisitions CSVs, split "by UTM source" and/or "by UTM
 * campaign" (either file or both). For the days in a file its numbers replace Google's report,
 * which adds small sources and campaigns into "Other". Uploading the same days again replaces them.
 */
export async function importPlayUtm(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireStoreAccess();
  const files = UTM_FILES.map((f) => ({ ...f, file: formData.get(f.field) })).filter(
    (f): f is typeof f & { file: File } => f.file instanceof File && f.file.size > 0,
  );
  if (files.length === 0) return { ok: false, message: "Choose at least one CSV file: by UTM source, by UTM campaign, or both." };
  const tooBig = files.find((f) => f.file.size > MAX_BYTES);
  if (tooBig) return { ok: false, message: `The ${tooBig.label} file is too big (max 2 MB). Export fewer days.` };

  try {
    const parsed = await Promise.all(
      files.map(async (f) => {
        try {
          return { ...f, data: parsePlayUtmCsv(decodeCsv(new Uint8Array(await f.file.arrayBuffer())), f.kind) };
        } catch (error) {
          throw new Error(`${f.label} file: ${errorMessage(error)}`);
        }
      }),
    );
    await prisma.$transaction(
      parsed.flatMap(({ kind, data }) => {
        const report = PLAY_UTM_REPORTS[kind];
        const field = kind === "source" ? "utmSource" : "utmCampaign";
        return [
          prisma.storeStat.deleteMany({ where: { store: "GOOGLE_PLAY", report, date: { in: data.days.map(dbDate) } } }),
          prisma.storeStat.createMany({
            data: data.rows.map((r) => ({
              store: "GOOGLE_PLAY" as const,
              report,
              split: "SOURCE" as const,
              date: dbDate(r.date),
              [field]: r.name,
              downloads: r.count,
            })),
          }),
        ];
      }),
    );
    await refreshStorePages();
    return { ok: true, message: parsed.map((p) => utmSummary(p.label, p.data)).join(" ") };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/**
 * Reads the referral portal's referral-codes CSV and saves only its total "Usage Count" for the
 * chosen day (uploading the same day again replaces it). The file itself isn't kept.
 */
export async function importReferralCodes(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireStoreAccess();
  const file = formData.get("file");
  const day = String(formData.get("date") ?? "");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose the referral codes CSV." };
  if (file.size > MAX_BYTES) return { ok: false, message: "That file is too big for a referral codes export (max 2 MB)." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return { ok: false, message: "Pick the date of the export." };
  if (dbDate(day).getTime() > Date.now()) return { ok: false, message: "The date can’t be in the future." };

  try {
    const { total, codes, used } = parseReferralCodesCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
    const note = `${codes} codes, ${used} used`;
    // Downloads are saved later, once both stores have published every day up to `day`.
    await prisma.referralDownload.upsert({
      where: { date: dbDate(day) },
      create: { date: dbDate(day), count: total, note },
      update: { count: total, downloads: null, note },
    });
    await refreshStorePages();
    return {
      ok: true,
      message: `Total usage ${total.toLocaleString("en")} saved for ${day} (${note}). It shows on App Stores once Play Store and App Store data reach ${day}.`,
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/**
 * Saves App Store Connect's all-time deletions as of a day (`total`, `date`). It replaces any total
 * entered before; an empty total clears it.
 */
export async function saveAppleDeletions(_prev: ImportState, formData: FormData): Promise<ImportState> {
  await requireStoreAccess();
  const text = String(formData.get("total") ?? "").trim();
  const day = String(formData.get("date") ?? "");
  const total = text === "" ? null : Number(text);
  if (total !== null && (!Number.isInteger(total) || total < 0 || total > 10_000_000)) {
    return { ok: false, message: "Enter a whole number, 0 or more." };
  }
  if (total !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)))) {
    return { ok: false, message: "Pick the day App Store Connect’s total goes up to." };
  }
  if (total !== null && dbDate(day).getTime() > Date.now()) return { ok: false, message: "The date can’t be in the future." };

  await prisma.$transaction([
    prisma.storeStat.deleteMany({ where: { store: "APP_STORE", report: APPLE_DELETIONS_TOTAL_REPORT } }),
    ...(total === null
      ? []
      : [
          prisma.storeStat.create({
            data: { store: "APP_STORE", report: APPLE_DELETIONS_TOTAL_REPORT, split: "TOTAL", date: dbDate(day), uninstalls: total },
          }),
        ]),
  ]);
  await refreshStorePages();
  if (total === null) return { ok: true, message: "Cleared the total you entered." };
  const saved = await deletionsLeftOut();
  return {
    ok: true,
    message: `Saved ${total.toLocaleString("en")} deletions all time as of ${day}. Apple’s report has ${saved?.reported.toLocaleString("en") ?? 0}, so ${saved?.leftOut.toLocaleString("en") ?? 0} more are counted on ${day}.`,
  };
}
