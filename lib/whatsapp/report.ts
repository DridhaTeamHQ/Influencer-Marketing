import { dailyAdsFetch } from "@/lib/ads/daily-fetch";
import { metaAdsMissingEnv } from "@/lib/ads/meta-ads-sync";
import { getAdsOverview, type AdsOverviewData, type PlatformKey } from "@/lib/ads/overview";
import { getInstallsComparison, totalsOf } from "@/lib/app-users/comparison";
import { appUsersSyncStatus, syncAppUsersIfStale } from "@/lib/app-users/sync";
import { timeAgo } from "@/lib/format";
import { parseStoreRange, shiftStoreDay } from "@/lib/stores/range";
import { indiaToday } from "@/lib/stores/shared";

// Same formats as the Ads Overview's cards.
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const money = (n: number | null) => (n === null ? "—" : inr.format(n));
const count = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const day = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const line = (label: string, value: string, hint?: string) => `${label}: *${value}*${hint ? ` (${hint})` : ""}`;

const short = (key: PlatformKey) => (key === "meta" ? "Meta" : "Google");

/** The Spend and Installs cards of the Ads page's Overview tab, with the cost per registered user in place of the cost per install. */
function overviewSection({ platforms, included, counted, days }: AdsOverviewData, costPerUser: number | null) {
  const withInstalls = included.flatMap((p) => (p.installs ? [{ ...p, installs: p.installs }] : []));
  // The totals only count days every platform has numbers for.
  const countedDays = days.filter((d) => d.installSpend !== null && d.installs !== null);
  const countedInstalls = (key: PlatformKey) =>
    countedDays.reduce((sum, d) => sum + ((key === "meta" ? d.metaInstalls : d.googleInstalls) ?? 0), 0);

  return [
    "*Overview*",
    line("Install spend", counted.through ? money(counted.spend) : "—"),
    ...withInstalls.map((p) =>
      line(`${short(p.key)} spend`, money(p.installs.spend), counted.spend ? `${Math.round((p.installs.spend / counted.spend) * 100)}%` : undefined),
    ),
    line(
      "Total installs",
      counted.through ? count.format(counted.installs) : "—",
      counted.through ? withInstalls.map((p) => `${count.format(countedInstalls(p.key))} ${short(p.key)}`).join(" + ") : "no install counts yet",
    ),
    ...platforms.map((p) =>
      line(
        `${short(p.key)} installs`,
        p.installs ? count.format(p.installs.count) : "—",
        p.missing ?? (p.installs ? `${money(p.installs.costPerInstall)} CPI` : "no install count yet"),
      ),
    ),
    line("Cost per registered user", money(costPerUser)),
  ].join("\n");
}

/**
 * The WhatsApp message: the spend and installs cards of the Ads page's Overview tab (install campaigns)
 * for yesterday (India time), the last full day, and then for everything up to and including it. The page
 * says the same when those dates are picked there. The cost per registered user is the Dashboard's overall
 * one: install ad spend over everyone who joined on days with install ads. Impressions, clicks and CTR are left out on purpose.
 * Throws when neither platform can be read.
 */
export async function buildAdsReport() {
  const today = indiaToday();
  const yesterday = shiftStoreDay(today, -1);
  const dayEnd = new Date(`${today}T00:00:00+05:30`);
  // First the day's fetch, unless Meta was already fetched today; everything after it reads saved numbers
  // (savedOnly), so sending a report, however often, asks Meta once a day at most.
  await Promise.all([
    metaAdsMissingEnv().length
      ? null
      : dailyAdsFetch().catch((e: unknown) => console.error("[whatsapp] the daily ads fetch failed:", e)),
    // Sign-ups have their own daily sync, later in the morning.
    syncAppUsersIfStale().catch((e: unknown) => console.error("[whatsapp] reading the newest app users failed:", e)),
  ]);

  const allTime = parseStoreRange({ range: "all" }, today, { endLagDays: 1 });
  const [daily, overall] = await Promise.all(
    [parseStoreRange({ from: yesterday, to: yesterday }), allTime].map((range) => getAdsOverview(range, (channel) => channel, { savedOnly: true })),
  );
  if (!daily.included.length && !overall.included.length) {
    throw new Error(`No ads data: ${overall.platforms.map((p) => `${p.label}: ${p.missing}`).join("; ")}`);
  }

  const [joined, signups] = await Promise.all([
    getInstallsComparison({ from: null, to: yesterday, today, savedOnly: true }).catch((e: unknown) => {
      console.error("[whatsapp] the cost per registered user failed:", e);
      return null;
    }),
    appUsersSyncStatus(),
  ]);
  const userCost = (from: string) => joined && totalsOf(joined.days.filter((d) => d.date >= from)).costPerUser;

  const read = overall.included.flatMap((p) => (p.updatedAt ? [{ label: p.label, at: p.updatedAt }] : []));
  const early = [...read, { label: "The sign-up list", at: signups.syncedAt ?? new Date(0) }].filter((p) => p.at < dayEnd).map((p) => p.label);
  return [
    `*DailyMattr ads report*`,
    `*━━ ${day(yesterday)} ━━*`,
    overviewSection(daily, userCost(yesterday)),
    `*━━ OVERALL ━━*`,
    overviewSection(overall, userCost(allTime.from)),
    `_${read.map((p) => `${p.label} updated ${timeAgo(p.at)}`).join(" · ")}_`,
    ...(early.length ? [`_${early.join(" and ")} was last read before the day ended, so its numbers may still go up._`] : []),
  ].join("\n\n");
}
