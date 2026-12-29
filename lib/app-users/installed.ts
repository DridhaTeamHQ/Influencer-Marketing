import { prisma } from "@/lib/prisma";
import type { AppStore } from "@/lib/generated/prisma/enums";
import { shiftStoreDay, type StoreRange } from "@/lib/stores/range";
import { dbDate, isoDay } from "@/lib/stores/shared";
import { getStoreDownloadDays, getStoreReport, worst, type Accuracy, type DayRow, type StoreDownloadDays } from "@/lib/stores/stats";

/**
 * Who still has the app, who deleted it and who installed it again, per store. The numbers are the
 * App Stores page's own (getStoreReport), so the two pages always agree.
 *
 * Google counts the phones that have the app, while Apple doesn't, and leaves small deletion counts
 * out of its report. So on iPhone `deleted` is less than the real number and `installed`, worked out
 * from it, is more. The same goes for both stores added up (overallOf), so those are labelled too.
 *
 * None of this says who opens the app: the store reports don't have it.
 */

/** Null when the store has no number: not published yet, or not reported. */
export type InstalledNumbers = {
  downloads: number | null;
  reinstalled: number | null;
  deleted: number | null;
  /** Phones with the app; per day only on Android. */
  installed: number | null;
};

export type InstalledStore = {
  totals: InstalledNumbers;
  /** Whether each total is the store's own number, that number with some left out, or worked out here. */
  accuracy: Record<keyof InstalledNumbers, Accuracy>;
  /**
   * What an estimated `installed` is worked out from: everything from the first download up to `through`,
   * which is more than `totals` when the dates start later.
   */
  installedFrom: Pick<InstalledNumbers, "downloads" | "reinstalled" | "deleted">;
  /** Last day of these dates the store has published. */
  through: string | null;
};

export type InstalledDay = { date: string; android: InstalledNumbers; ios: InstalledNumbers };

export type InstalledData = {
  /** Oldest first, from the first download on. */
  days: InstalledDay[];
  android: InstalledStore;
  ios: InstalledStore;
};

/** Google's count of phones with the app, per day. */
async function activeDevicesByDay(from: string, to: string) {
  const rows = await prisma.storeStat.findMany({
    where: {
      store: "GOOGLE_PLAY",
      report: "play_installs",
      split: "TOTAL",
      activeDevices: { not: null },
      date: { gte: dbDate(from), lte: dbDate(to) },
    },
    select: { date: true, activeDevices: true },
  });
  return new Map(rows.map((r) => [isoDay(r.date), r.activeDevices]));
}

const NOTHING: InstalledNumbers = { downloads: null, reinstalled: null, deleted: null, installed: null };

const publishedOn = (store: StoreDownloadDays, day: string) => !!store.from && !!store.to && day >= store.from && day <= store.to;

/** How many days from one day to another, both included. */
const daysBetween = (from: string, to: string) => Math.round((dbDate(to).getTime() - dbDate(from).getTime()) / 86_400_000) + 1;

async function readStore(store: AppStore, range: StoreRange) {
  const [report, published] = await Promise.all([getStoreReport(store, range), getStoreDownloadDays(store)]);
  const overlaps = published.from && published.to && published.from <= range.to && published.to >= range.from;
  const through = overlaps ? (published.to! < range.to ? published.to : range.to) : null;
  const numbers = (row: Pick<DayRow, "downloads" | "reinstalls" | "uninstalls">): InstalledNumbers => ({
    downloads: row.downloads,
    reinstalled: report.has.reinstalls ? row.reinstalls : null,
    deleted: report.has.uninstalls ? row.uninstalls : null,
    installed: null,
  });
  const totals = through ? { ...numbers(report.totals), installed: report.active?.value ?? null } : NOTHING;
  // Dates that start after the first download leave out part of what `installed` counts, so read that too.
  const start = published.from;
  const partial = through && start && start < range.from && report.accuracy.active === "estimate";
  const everything = partial ? numbers((await getStoreReport(store, { ...range, key: "custom", from: start, days: daysBetween(start, range.to) })).totals) : totals;
  return {
    published,
    byDay: new Map(report.daily.map((row) => [row.date, numbers(row)])),
    summary: {
      totals,
      installedFrom: everything,
      accuracy: {
        downloads: report.accuracy.downloads,
        // Google reports installs and first-time installs; reinstalls are the difference (see google-play.ts).
        reinstalled: store === "GOOGLE_PLAY" ? "estimate" : report.accuracy.reinstalls,
        deleted: report.accuracy.uninstalls,
        installed: report.accuracy.active,
      },
      through,
    } satisfies InstalledStore,
  };
}

export async function getInstalledData(range: StoreRange): Promise<InstalledData> {
  const [play, apple, active] = await Promise.all([
    readStore("GOOGLE_PLAY", range),
    readStore("APP_STORE", range),
    activeDevicesByDay(range.from, range.to),
  ]);

  // Nothing exists before the first download, so earlier dates would only be empty rows.
  const first = [play.published.from, apple.published.from].filter((d) => d !== null).sort()[0];
  const days: InstalledDay[] = [];
  if (first) {
    for (let day = range.from > first ? range.from : first; day <= range.to; day = shiftStoreDay(day, 1)) {
      const android = publishedOn(play.published, day) ? play.byDay.get(day) : undefined;
      const ios = publishedOn(apple.published, day) ? apple.byDay.get(day) : undefined;
      days.push({
        date: day,
        android: android ? { ...android, installed: active.get(day) ?? null } : NOTHING,
        // Apple leaves out small counts, so a day without deletions in its report isn't a real 0.
        ios: ios ? { ...ios, deleted: ios.deleted || null } : NOTHING,
      });
    }
  }
  return { days, android: play.summary, ios: apple.summary };
}

/** Both stores added up; a store without a number for these dates is left out. Only as exact as its least exact part. */
export function overallOf(android: InstalledStore, ios: InstalledStore): Pick<InstalledStore, "totals" | "accuracy"> {
  const add = (key: keyof InstalledNumbers) => {
    const parts = [android, ios].filter((store) => store.totals[key] !== null);
    return {
      total: parts.length ? parts.reduce((sum, store) => sum + store.totals[key]!, 0) : null,
      accuracy: worst(parts.map((store) => store.accuracy[key])),
    };
  };
  const [downloads, reinstalled, deleted, installed] = [add("downloads"), add("reinstalled"), add("deleted"), add("installed")];
  return {
    totals: { downloads: downloads.total, reinstalled: reinstalled.total, deleted: deleted.total, installed: installed.total },
    accuracy: {
      downloads: downloads.accuracy,
      reinstalled: reinstalled.accuracy,
      deleted: deleted.accuracy,
      installed: installed.accuracy,
    },
  };
}
