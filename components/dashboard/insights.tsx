import type { ReactNode } from "react";
import { after, connection } from "next/server";
import { ChartNoAxesColumnIcon } from "lucide-react";
import { RefreshInsightsButton } from "@/components/dashboard/refresh-insights-button";
import { NotesInfo } from "@/components/stores/accuracy-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { insightsAvailable, readInsights, writeInsights } from "@/lib/dashboard/insights";
import { timeAgo } from "@/lib/format";

const dayOnly = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

function Box({ children }: { children: ReactNode }) {
  return <section aria-label="Insights" className="mb-4 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10 sm:px-6 sm:py-5">{children}</section>;
}

/** What the newest numbers come down to and what to do, written by AI once a day. See lib/dashboard/insights.ts. */
export async function DashboardInsights({ today }: { today: string }) {
  await connection();
  if (!insightsAvailable()) return null;

  let saved = await readInsights();
  if (saved.stale) {
    // The first ones ever are worth the wait; after that yesterday's show while new ones are written.
    if (saved.insights) after(() => writeInsights(today));
    else saved = await writeInsights(today);
  }
  const { insights, writtenAt, error } = saved;

  if (!insights) {
    return (
      <Box>
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground">Insights couldn’t be written: {error ?? "try again."}</p>
          <RefreshInsightsButton />
        </div>
      </Box>
    );
  }

  const points = [
    { label: "Do now", text: insights.doNow },
    { label: "Then", text: insights.next },
    { label: "Going well", text: insights.goingWell },
  ];
  return (
    <Box>
      <div className="flex items-start justify-between gap-3">
        <h2 className="flex items-start gap-2 font-heading text-base leading-snug font-medium">
          <ChartNoAxesColumnIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            Growth summary{" "}
            <NotesInfo
              label="About these insights"
              notes={[
                "This summary uses the latest available 14 days, even when you change the dashboard dates.",
                `AI summarises the figures after the morning update.${writtenAt ? ` Last updated ${timeAgo(writtenAt)}.` : ""}`,
              ]}
            />
          </span>
        </h2>
        <div className="-mt-1 -mr-1 shrink-0">
          <RefreshInsightsButton />
        </div>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {dayOnly(insights.from)} – {dayOnly(insights.to)} · Compared with the previous 14 days
      </p>
      <dl className="mt-4 space-y-3 border-t pt-4">
        {points.map(({ label, text }) => (
          <div key={label} className="grid gap-1 sm:grid-cols-[6rem_1fr] sm:gap-3">
            <dt className="font-medium">{label}</dt>
            <dd className="text-muted-foreground">{text}</dd>
          </div>
        ))}
      </dl>
    </Box>
  );
}

export function InsightsLoading() {
  return (
    <Box>
      <Skeleton className="h-6 w-96 max-w-full" />
      <div className="mt-3 space-y-2">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-4/5" />
        <Skeleton className="h-5 w-3/5" />
      </div>
    </Box>
  );
}
