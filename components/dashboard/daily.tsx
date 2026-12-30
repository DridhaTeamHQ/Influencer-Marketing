import { DailyCard } from "@/components/app-users/daily-card";
import type { GrowthSummary } from "@/lib/dashboard/growth";

/** The App Users page's day by day table, on the Dashboard's dates and without the referral code sign-ups. Nothing without a day to show. */
export async function DailySection({ growth }: { growth: Promise<GrowthSummary> }) {
  const { days, totals, same, through } = await growth;
  return days.length ? <DailyCard days={days} totals={totals} same={same} showReferred={false} through={through} className="mb-4" /> : null;
}
