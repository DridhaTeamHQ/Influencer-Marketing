import { isoDay } from "@/lib/stores/shared";

/**
 * Reads a Play Console Statistics export ("Users lost", daily) into uninstalls per day.
 * Exports come in a few shapes, so this accepts:
 * - UTF-8 or UTF-16 files, with or without a few title lines before the table,
 * - dates like 2026-10-05, 10/5/26, 10/5/2026 or "Oct 5, 2026",
 * - one number column, or one column per country/source (added up), optionally with a total column.
 */

export type ParsedImport = { days: { date: string; count: number }[]; columns: string[] };

export function decodeCsv(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return new TextDecoder("utf-8").decode(bytes);
}

export function splitRow(line: string, delimiter: string) {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === delimiter && !quoted) {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

/** YYYY-MM-DD from the date formats Play Console exports use, or null. */
export function parseDay(value: string) {
  const v = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const us = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (us) {
    const year = us[3]!.length === 2 ? 2000 + Number(us[3]) : Number(us[3]);
    return isoDay(new Date(Date.UTC(year, Number(us[1]) - 1, Number(us[2]))));
  }
  const parsed = Date.parse(`${v} UTC`);
  if (!Number.isNaN(parsed)) return isoDay(new Date(parsed));
  return null;
}

const toNumber = (cell: string) => {
  const cleaned = cell.replace(/[,\s]/g, "");
  if (cleaned === "" || cleaned === "-") return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

const TOTAL_COLUMN = /^(all|total)\b|users lost|uninstall|lost/i;

/** The file's lines as cells, comma- or tab-separated. */
function readRows(text: string) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const delimiter = lines.some((l) => l.includes("\t")) && !lines.some((l) => l.includes(",")) ? "\t" : ",";
  return lines.map((l) => {
    const cells = splitRow(l, delimiter);
    // An unquoted "Oct 5, 2026" splits at its comma: put the date back together.
    if (/^[A-Za-z]{3,9}\.? \d{1,2}$/.test(cells[0] ?? "") && /^\d{4}$/.test(cells[1] ?? "")) {
      cells.splice(0, 2, `${cells[0]}, ${cells[1]}`);
    }
    return cells;
  });
}

/** Play reports the return date, not the first-open date. Never add a country to the worldwide total. */
export function parseRetentionCsv(text: string) {
  const rows = readRows(text);
  const index = rows.findIndex(([name]) => /^date$/i.test(name));
  if (index < 0) throw new Error("Choose a daily Play Console CSV with a Date column.");
  const header = rows[index];
  const day = header.length === 2 && /^day 15 devices$/i.test(header[1]) ? 15 : 7;
  if (day === 7 && /uninstalls|users lost|acquisitions|installs|user retention|\b(?!7\b)\d+[- ]day|day 15|retention rate/i.test(header.join(" "))) {
    throw new Error("Use a 7-day device retention export or a Date,Day 15 devices CSV.");
  }
  const total = header.findIndex((name) => /all countries|all regions|^total\b/i.test(name));
  const column = total > 0 ? total : header.length === 2 ? 1 : -1;
  if (column < 0) throw new Error("Export all countries and regions with the total included.");
  const seen = new Set<string>();
  const days = [];
  for (const cells of rows.slice(index + 1)) {
    const date = parseDay(cells[0]);
    if (!date) continue;
    const value = cells[column]?.replace(/,/g, "");
    if (!value || value === "-") continue;
    if (!/^\d+$/.test(value) || Number(value) > 2147483647 || seen.has(date) ||
        !Number.isFinite(Date.parse(date)) || isoDay(new Date(date)) !== date) {
      throw new Error(`Check the date and device count for ${date}. Include only one row per day.`);
    }
    seen.add(date);
    days.push({ date, uniqueUsers: Number(value) });
  }
  if (!days.length) throw new Error("No daily device counts found.");
  return { day, days } as const;
}

export function parseDailyCountCsv(text: string): ParsedImport {
  const rows = readRows(text);

  // The table starts at the first row whose first cell says "Date".
  // Title lines like "Start Date,7/22/26" aren't the header.
  const headerIndex = rows.findIndex((r) => /^(date|day)/i.test(r[0] ?? ""));
  if (headerIndex < 0) throw new Error("Couldn’t find a “Date” column. Export the report as CSV with a daily interval.");
  const header = rows[headerIndex]!;
  const body = rows.slice(headerIndex + 1).filter((r) => parseDay(r[0] ?? "") !== null);
  if (body.length === 0) throw new Error("No dated rows found in the file.");

  // Number columns: every column after Date where all rows hold a number.
  const numeric = header
    .map((name, i) => ({ name, i }))
    .slice(1)
    .filter(({ i }) => body.every((r) => toNumber(r[i] ?? "") !== null));
  if (numeric.length === 0) throw new Error("No number columns found next to the dates.");

  // Prefer a total column; otherwise add up the per-country / per-source columns.
  const total = numeric.length > 1 ? numeric.find(({ name }) => TOTAL_COLUMN.test(name)) : undefined;
  const used = total ? [total] : numeric;

  const byDay = new Map<string, number>();
  for (const r of body) {
    const date = parseDay(r[0]!)!;
    const count = used.reduce((sum, { i }) => sum + (toNumber(r[i] ?? "") ?? 0), 0);
    byDay.set(date, (byDay.get(date) ?? 0) + Math.round(count));
  }
  return {
    days: [...byDay].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
    columns: used.map(({ name }) => name || "(unnamed)"),
  };
}

type NamedCount = { date: string; name: string; count: number };

/** A total column or row ("All UTM sources", "Total"): kept apart from the named ones. */
const TOTAL_NAME = /^(all|total)\b/i;

type ByNameOptions = {
  /** In files with one row per day and name, the header of the names column. */
  nameColumn: RegExp;
  cleanName: (name: string) => string;
  errors: { noDate: string; noCount: string; noNames: string };
};

/**
 * Reads a daily export split by name (app, UTM source, …). Accepts a Date column with one number
 * column per name, or one row per day and name with a names column and a number column. Every
 * day × name is returned, zeros included, so the file says which days it covers. A total column
 * or row, if any, comes back as `totals` (per day) instead of a name.
 */
function parseByNameCsv(text: string, o: ByNameOptions) {
  const rows = readRows(text);
  const headerIndex = rows.findIndex((r) => r.some((c) => /^(date|day)/i.test(c)));
  if (headerIndex < 0) throw new Error(o.errors.noDate);
  const header = rows[headerIndex]!;
  const dateCol = header.findIndex((c) => /^(date|day)/i.test(c));
  const body = rows.slice(headerIndex + 1).filter((r) => parseDay(r[dateCol] ?? "") !== null);
  if (body.length === 0) throw new Error("No dated rows found in the file.");

  // Percentage columns ("62.5%") aren't numbers here, so they're never counted.
  const isNumberCol = (i: number) => i !== dateCol && body.every((r) => toNumber(r[i] ?? "") !== null);
  const count = (r: string[], i: number) => Math.round(toNumber(r[i] ?? "") ?? 0);
  const out: NamedCount[] = [];
  const totals = new Map<string, number>();
  const addTotal = (date: string, n: number) => totals.set(date, (totals.get(date) ?? 0) + n);
  const nameCol = header.findIndex((c, i) => i !== dateCol && o.nameColumn.test(c) && !isNumberCol(i));

  if (nameCol >= 0) {
    // One row per day and name: the count is the first number column after the names.
    const countCol = header.findIndex((_, i) => i !== nameCol && isNumberCol(i));
    if (countCol < 0) throw new Error(o.errors.noCount);
    for (const r of body) {
      const date = parseDay(r[dateCol]!)!;
      const name = o.cleanName(r[nameCol]?.trim() ?? "");
      if (TOTAL_NAME.test(name)) addTotal(date, count(r, countCol));
      else if (name) out.push({ date, name, count: count(r, countCol) });
    }
  } else {
    // One column per name, plus maybe a total column.
    const columns = header
      .map((name, i) => ({ name: o.cleanName(name.trim()), i }))
      .filter(({ name, i }) => name && isNumberCol(i));
    const totalCol = columns.find(({ name }) => TOTAL_NAME.test(name));
    const named = columns.filter(({ name }) => !TOTAL_NAME.test(name));
    if (named.length === 0) throw new Error(o.errors.noNames);
    for (const r of body) {
      const date = parseDay(r[dateCol]!)!;
      for (const { name, i } of named) out.push({ date, name, count: count(r, i) });
      if (totalCol) addTotal(date, count(r, totalCol.i));
    }
  }

  // The same day and name twice (e.g. repeated rows) are added up.
  const merged = new Map<string, NamedCount>();
  for (const row of out) {
    const key = `${row.date}\u0000${row.name}`;
    const existing = merged.get(key);
    if (existing) existing.count += row.count;
    else merged.set(key, { ...row });
  }
  const result = [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (!result.some((r) => r.count > 0)) throw new Error("Every number in the file is 0.");
  return { rows: result, names: [...new Set(result.map((r) => r.name))], totals };
}

export type ParsedReferrers = { rows: { date: string; referrer: string; count: number }[]; referrers: string[] };

const REFERRER_COLUMN = /referr?er|source/i;

/** App Store Connect names its export columns "WhatsApp Messenger Total Downloads": keep the app name. */
export const cleanReferrerName = (name: string) => name.replace(/\s*[-–:]?\s*(total\s+)?downloads?\s*$/i, "").trim() || name;

/**
 * Reads App Store Connect's Analytics export of Total Downloads "By App Referrer" (daily). Accepts
 * a Date column with one column per app (how App Store Connect exports it), or one row per day and
 * app with Date, App Referrer and a number column. A total column, if any, is left out.
 */
export function parseAppReferrerCsv(text: string): ParsedReferrers {
  const { rows, names } = parseByNameCsv(text, {
    nameColumn: REFERRER_COLUMN,
    cleanName: cleanReferrerName,
    errors: {
      noDate: "Couldn’t find a “Date” column. In App Store Connect pick Days, then export the chart as CSV.",
      noCount: "No downloads column found next to the app names.",
      noNames: "No app columns found next to the dates. Export the chart “By App Referrer”.",
    },
  });
  return { rows: rows.map((r) => ({ date: r.date, referrer: r.name, count: r.count })), referrers: names };
}

export type ParsedAppCampaigns = {
  rows: { date: string; campaign: string; count: number }[];
  campaigns: string[];
  days: string[];
  /**
   * The file lists every campaign for its days (a Campaigns page export), so a campaign it doesn't
   * list had 0 those days; it's saved with an empty-named marker row per day. Otherwise (a Metrics
   * export) it only covers the campaigns in it.
   */
  complete: boolean;
};

/** The "Start Date,9/11/26" and "End Date,12/9/26" lines App Store Connect writes above its tables. */
function exportDates(table: string[][]) {
  const value = (label: RegExp) => {
    const row = table.find((r) => label.test(r[0] ?? ""));
    return row ? parseDay(row[1] ?? "") : null;
  };
  const from = value(/^start\s*date$/i);
  const to = value(/^end\s*date$/i);
  return from && to ? { from, to } : null;
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
const longDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** A Metrics export must have one row per day; Weeks or Months would put a whole period on one day. */
function requireDaily(days: string[], dates: { from: string; to: string } | null) {
  const sorted = [...days].sort();
  const gap = sorted.some((d, i) => i > 0 && daysBetween(sorted[i - 1]!, d) !== 2);
  const short = dates !== null && sorted.length !== daysBetween(dates.from, dates.to);
  if (gap || short) throw new Error("This file has one row per week or month. In Metrics set the chart to Days, then export again.");
}

const SPLIT_BY_CAMPAIGN = "In Metrics change “By Date” to “By Campaign” (chart set to Days), then export again.";

/**
 * Reads an App Store Connect campaigns export:
 * - Metrics, Total Downloads “By Campaign”, Days: a Date column and one column per campaign. The best
 *   one: every campaign, every day, in one file.
 * - Metrics, Total Downloads “By Date”, Days, with one campaign picked in the Campaign filter (named on
 *   the "Campaign" line above the table): that campaign, every day. With several campaigns picked the
 *   column adds them together and can't be split, so it's refused.
 * - Acquisition → Campaigns, exported with ⤓: one total per campaign for the dates on its "Start Date"
 *   and "End Date" lines, so only a single day is accepted.
 */
export function parseAppCampaignCsv(text: string): ParsedAppCampaigns {
  const table = readRows(text);
  const dates = exportDates(table);
  const dateHeader = table.findIndex((r) => /^(date|day)$/i.test(r[0]?.trim() ?? ""));
  const tableHeader = table.findIndex((r) => r.some((c) => /^(name|campaign)s?$/i.test(c)) && r.some((c) => /downloads?/i.test(c)));
  const done = (rows: ParsedAppCampaigns["rows"], complete: boolean): ParsedAppCampaigns => ({
    rows,
    campaigns: [...new Set(rows.map((r) => r.campaign).filter(Boolean))],
    days: [...new Set(rows.map((r) => r.date))].sort(),
    complete,
  });

  // Campaigns page export: one total per campaign, no Date column.
  if (tableHeader >= 0 && dateHeader < 0) {
    if (!dates) {
      throw new Error("Couldn’t find the file’s Start Date and End Date. Upload the file exactly as App Store Connect’s Campaigns page exports it.");
    }
    if (dates.from !== dates.to) {
      throw new Error(
        `This file is one total for ${longDay(dates.from)} – ${longDay(dates.to)} (${daysBetween(dates.from, dates.to)} days), so it can’t be split into days. Pick one day in App Store Connect (date button → Days), or use a Metrics export for many days.`,
      );
    }
    const header = table[tableHeader]!;
    const nameCol = header.findIndex((c) => /^(name|campaign)s?$/i.test(c));
    const countCol = header.findIndex((c) => /total downloads?/i.test(c));
    const col = countCol >= 0 ? countCol : header.findIndex((c) => /downloads?/i.test(c));
    const rows: ParsedAppCampaigns["rows"] = [{ date: dates.from, campaign: "", count: 0 }];
    for (const r of table.slice(tableHeader + 1)) {
      const campaign = r[nameCol]?.trim() ?? "";
      const count = toNumber(r[col] ?? "");
      if (!campaign || TOTAL_NAME.test(campaign) || count === null) continue;
      rows.push({ date: dates.from, campaign, count: Math.round(count) });
    }
    return done(rows, true);
  }

  if (dateHeader < 0) throw new Error(`Couldn’t read this file as an App Store Connect campaigns export. ${SPLIT_BY_CAMPAIGN}`);
  const header = table[dateHeader]!.map((c) => c.trim());
  const valueColumns = header.slice(1).filter(Boolean);
  if (valueColumns.some((c) => /downloads?/i.test(c) && !/total downloads?/i.test(c))) {
    throw new Error("This export isn’t Total Downloads. In Metrics pick Downloads: Total Downloads, then export again.");
  }

  // "By Date": one Total Downloads column for the campaign(s) in the Campaign filter.
  if (valueColumns.length === 1 && TOTAL_NAME.test(valueColumns[0]!)) {
    const filter = table.find((r) => /^campaigns?$/i.test(r[0]?.trim() ?? "") && !r.some((c) => /downloads?/i.test(c)));
    const picked = filter?.slice(1).map((c) => c.trim()).filter(Boolean) ?? [];
    if (picked.length === 0) throw new Error(`This file is the app’s downloads, not one campaign’s. ${SPLIT_BY_CAMPAIGN}`);
    if (picked.length > 1) {
      throw new Error(
        `This file adds ${picked.length} campaigns together (${picked.join(", ")}), so each one’s downloads can’t be told apart. ${SPLIT_BY_CAMPAIGN} Or keep only one campaign in the Campaign filter.`,
      );
    }
    const rows: ParsedAppCampaigns["rows"] = [];
    for (const r of table.slice(dateHeader + 1)) {
      const date = parseDay(r[0] ?? "");
      const count = toNumber(r[1] ?? "");
      if (date && count !== null) rows.push({ date, campaign: picked[0]!, count: Math.round(count) });
    }
    if (rows.length === 0) throw new Error("No dated rows found in the file.");
    requireDaily(rows.map((r) => r.date), dates);
    return done(rows, false);
  }

  // "By Campaign": a Date column and one Total Downloads column per campaign.
  const rows = parseByNameCsv(text, {
    nameColumn: /^campaigns?$/i,
    cleanName: cleanReferrerName,
    errors: {
      noDate: `Couldn’t find the Date column. ${SPLIT_BY_CAMPAIGN}`,
      noCount: "No downloads column found next to the campaign names.",
      noNames: `No campaign columns found next to the dates. ${SPLIT_BY_CAMPAIGN}`,
    },
  }).rows.map((r) => ({ date: r.date, campaign: r.name, count: r.count }));
  requireDaily([...new Set(rows.map((r) => r.date))], dates);
  return done(rows, false);
}

export type PlayUtmKind = "source" | "campaign";

/** Installs Play Console puts in a total but not in a column: sources or campaigns not ticked before exporting. */
export const PLAY_UTM_NOT_EXPORTED = "Other (not in export)";

const PLAY_UTM = {
  // Exact header only: "All UTM sources (% of total)" is a percentage column, not the names.
  source: { label: "UTM source", other: "UTM campaign", nameColumn: /^(utm.?)?source$/i },
  campaign: { label: "UTM campaign", other: "UTM source", nameColumn: /^(utm.?)?campaign$/i },
} as const;

/** Marks Play Console's "No UTM source specified" column while parsing; saved as an empty source. */
const UNTAGGED = "\u0001untagged";

/** Column names as Play Console shows them, without a "Store listing acquisitions …:" prefix if the export adds one. */
function cleanPlayUtmName(name: string) {
  const n = name.replace(/^store listing acquisitions\b[^:]*:\s*/i, "").trim();
  return /^no utm (source|campaign)/i.test(n) ? UNTAGGED : n;
}

export type ParsedPlayUtm = {
  /** One row per day and name; untagged installs have an empty name. */
  rows: NamedCount[];
  days: string[];
  /** Acquisitions in Play Console's total that no column in the file covers. */
  notExported: number;
};

/**
 * Reads a Play Console Statistics export of Store listing acquisitions, daily, split "by UTM source"
 * or "by UTM campaign". When the file has Play Console's total column, whatever the ticked
 * sources/campaigns don't add up to is kept as PLAY_UTM_NOT_EXPORTED, so the day totals still match.
 */
export function parsePlayUtmCsv(text: string, kind: PlayUtmKind): ParsedPlayUtm {
  const want = PLAY_UTM[kind];
  const mentions = (k: PlayUtmKind) => new RegExp(`utm ${k}`, "i").test(text);
  if (!mentions(kind) && mentions(kind === "source" ? "campaign" : "source")) {
    throw new Error(`This file is split by ${want.other}, not ${want.label}. Put it in the other box.`);
  }
  const { rows, totals } = parseByNameCsv(text, {
    nameColumn: want.nameColumn,
    cleanName: cleanPlayUtmName,
    errors: {
      noDate:
        "Couldn’t find a “Date” column. In Play Console set the interval to Daily, then Export report → Export time series (CSV), not “change analysis”.",
      noCount: `No acquisitions column found next to the ${want.label} names.`,
      noNames: `No ${want.label} columns found next to the dates. Set “by” to ${want.label} before exporting.`,
    },
  });

  const named = new Map<string, number>();
  for (const r of rows) named.set(r.date, (named.get(r.date) ?? 0) + r.count);
  let notExported = 0;
  const out = rows.map((r) => ({ ...r, name: r.name === UNTAGGED ? "" : r.name }));
  for (const [date, total] of totals) {
    const missing = total - (named.get(date) ?? 0);
    if (missing > 0) {
      out.push({ date, name: PLAY_UTM_NOT_EXPORTED, count: missing });
      notExported += missing;
    }
  }
  return { rows: out, days: [...new Set(out.map((r) => r.date))].sort(), notExported };
}

export type ParsedReferralCodes = { total: number; codes: number; used: number };

/** Adds up the "Usage Count" column of the referral portal's referral-codes export. */
export function parseReferralCodesCsv(text: string): ParsedReferralCodes {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const rows = lines.map((l) => splitRow(l, ","));
  const headerIndex = rows.findIndex((r) => r.some((c) => /^usage ?count$/i.test(c)));
  if (headerIndex < 0) throw new Error("Couldn’t find a “Usage Count” column. Upload the referral codes CSV from the referral portal.");
  const usageColumn = rows[headerIndex]!.findIndex((c) => /^usage ?count$/i.test(c));

  let total = 0;
  let codes = 0;
  let used = 0;
  for (const row of rows.slice(headerIndex + 1)) {
    const count = toNumber(row[usageColumn] ?? "");
    if (count === null || count < 0) throw new Error(`“${row[usageColumn]}” in the Usage Count column isn’t a number.`);
    codes++;
    total += count;
    if (count > 0) used++;
  }
  if (codes === 0) throw new Error("The file has no referral codes.");
  return { total, codes, used };
}
