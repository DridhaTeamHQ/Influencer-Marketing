import { metaAdsMissingEnv, metaAdsSyncedAt, syncMetaAds } from "@/lib/ads/meta-ads-sync";
import { getAdsOverview, type AdsOverviewData, type PlatformKey, type PlatformSummary } from "@/lib/ads/overview";
import { invalidate } from "@/lib/cache";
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

/**
 * The day's one automatic "Fetch now", for Meta and Google: when the last Meta sync is from before
 * yesterday ended, today's daily sync runs here, and saved Google copies older than a Meta sync are read
 * again (lib/ads/google-ads.ts). The sync refuses a second daily run and no "Fetch now" press is used.
 * A failure only means older numbers.
 */
async function fetchOnceADay(dayEnd: Date) {
  try {
    if (metaAdsMissingEnv().length) return;
    const syncedAt = await metaAdsSyncedAt();
    if (syncedAt && syncedAt >= dayEnd) return;
    const { status } = await syncMetaAds("daily");
    if (status !== "skipped") await invalidate("ads");
  } catch (e) {
    console.error("[whatsapp] the daily ads fetch failed:", e);
  }
}

const short = (key: PlatformKey) => (key === "meta" ? "Meta" : "Google");

/** The Spend and Installs cards of the Ads page's Overview tab. */
function overviewSection({ platforms, included, counted, days }: AdsOverviewData) {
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
    line("Cost per install", money(counted.costPerInstall)),
  ].join("\n");
}

/** The "Spend and installs" cards of the Ads page's Meta Ads or Google Ads tab. */
function platformSection(p: PlatformSummary) {
  if (p.missing) return `*${p.label}*\n${p.missing}`;
  return [
    `*${p.label}*`,
    line("Install spend", money(p.installs?.spend ?? null)),
    line("Installs", p.installs ? count.format(p.installs.count) : "—"),
    line("Cost per install", money(p.installs?.costPerInstall ?? null)),
  ].join("\n");
}

const sections = (data: AdsOverviewData) => [overviewSection(data), ...data.platforms.map(platformSection)].join("\n\n");

/**
 * The WhatsApp message: the spend and installs cards of the Ads page's Overview, Meta Ads and Google Ads tabs (install
 * campaigns) for yesterday (India time), the last full day, and then for everything up to and including
 * it. The page says the same when those dates are picked there. Impressions, clicks and CTR are left out on purpose.
 * Throws when neither platform can be read.
 */
export async function buildAdsReport() {
  const today = indiaToday();
  const yesterday = shiftStoreDay(today, -1);
  const dayEnd = new Date(`${today}T00:00:00+05:30`);
  await fetchOnceADay(dayEnd);

  const allTime = parseStoreRange({ range: "all" }, today, { endLagDays: 1 });
  const [daily, overall] = await Promise.all(
    [parseStoreRange({ from: yesterday, to: yesterday }), allTime].map((range) => getAdsOverview(range, (channel) => channel)),
  );
  if (!daily.included.length && !overall.included.length) {
    throw new Error(`No ads data: ${overall.platforms.map((p) => `${p.label}: ${p.missing}`).join("; ")}`);
  }

  const read = overall.included.flatMap((p) => (p.updatedAt ? [{ label: p.label, at: p.updatedAt }] : []));
  const early = read.filter((p) => p.at < dayEnd).map((p) => p.label);
  return [
    `*DailyMattr ads report*`,
    `*━━ ${day(yesterday)} ━━*`,
    sections(daily),
    `*━━ OVERALL ━━*`,
    sections(overall),
    `_${read.map((p) => `${p.label} updated ${timeAgo(p.at)}`).join(" · ")}_`,
    ...(early.length ? [`_${early.join(" and ")} was last read before the day ended, so its numbers may still go up._`] : []),
  ].join("\n\n");
}
