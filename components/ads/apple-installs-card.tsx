import { DownloadIcon } from "lucide-react";
import { StatCard } from "@/components/analytics/stat-card";
import { AccuracyInfo } from "@/components/stores/accuracy-badge";
import type { AdInstallSummary } from "@/lib/ads/installs";
import { formatNumber } from "@/lib/format";

const shortDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const UPLOAD = "Import → App Store campaign CSV";

/**
 * App Store installs from the ad link's App Store Connect campaign. Days with an uploaded campaign
 * export are exact; other days come from Apple's report, which leaves out small campaigns, so the
 * card says which days to upload. With no numbers at all it shows "—", not 0.
 */
export function AppleInstallsCard({ installs, connected }: { installs: AdInstallSummary; connected: boolean }) {
  const { apple, appleCampaign: campaign } = installs;
  const card = { icon: <DownloadIcon />, accent: "ios" as const, label: "App Store iPhone installs" };

  if (!connected) {
    return (
      <StatCard
        {...card}
        value="—"
        hint="Connect App Store Connect to add iPhone installs. Until then, cost per install counts Google Play only."
      />
    );
  }
  if (!installs.appleOn) {
    return (
      <StatCard
        {...card}
        value="—"
        hint={`No App Store numbers for campaign “${campaign || "—"}” in these dates: Apple’s report leaves out campaigns with few installs. Upload App Store Connect’s Campaigns page for each day with ad spend, one file per day (${UPLOAD}). Until then, cost per install counts Google Play only.`}
      />
    );
  }
  if (!apple.through) return <StatCard {...card} value="—" hint="No App Store data for these days yet" />;

  const exact = apple.reportDays === 0;
  const fromReport =
    apple.reportFrom && apple.reportTo
      ? `${formatNumber(apple.reportDays)} days with ad spend come from Apple’s report, which can show less. Upload ${shortDate(apple.reportFrom)} – ${shortDate(apple.reportTo)}, one file per day (${UPLOAD}), to make them exact`
      : "";
  return (
    <StatCard
      {...card}
      value={formatNumber(apple.installs)}
      tag={
        <AccuracyInfo
          accuracy={exact ? "exact" : "partial"}
          reason={
            exact
              ? "Every day comes from your uploaded App Store Connect campaign export: Total Downloads, as App Store Connect shows it."
              : "Some days with ad spend come from Apple’s report, which leaves out campaigns with only a few downloads a day, so it can show less than App Store Connect."
          }
        />
      }
      hint={`Campaign “${campaign}”, up to ${shortDate(apple.through)} · ${
        exact
          ? "from your uploads, matches App Store Connect"
          : apple.exactDays
            ? `${formatNumber(apple.exactDays)} days exact from your uploads, ${fromReport}`
            : fromReport
      }`}
    />
  );
}
