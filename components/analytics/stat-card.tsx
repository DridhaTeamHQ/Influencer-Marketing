import { ArrowDownRightIcon, ArrowUpRightIcon } from "lucide-react";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Accent colors match the chart series: Android, iOS, others, signups. */
const ACCENTS = {
  primary: "bg-primary/10 text-primary dark:bg-primary/30 dark:text-primary-foreground",
  android: "bg-chart-2/15 text-chart-2",
  ios: "bg-chart-1/15 text-chart-1",
  others: "bg-chart-3/15 text-chart-3",
  signups: "bg-chart-4/25 text-foreground",
} as const;

/** "↗ 12%" in green or red; null means "new": there was nothing before. `invert`: for costs, where a drop is good. */
export function ChangeBadge({ change, invert = false }: { change: number | null; invert?: boolean }) {
  const good = change === null || (invert ? change < 0 : change > 0);
  const bad = change !== null && (invert ? change > 0 : change < 0);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium",
        good
          ? "bg-primary/10 text-primary dark:bg-primary/30 dark:text-primary-foreground"
          : bad
            ? "bg-destructive/10 text-destructive"
            : "bg-muted text-foreground",
      )}
    >
      {change === null ? (
        "New"
      ) : (
        <>
          {change > 0 ? (
            <ArrowUpRightIcon className="size-3" />
          ) : change < 0 ? (
            <ArrowDownRightIcon className="size-3" />
          ) : null}
          {Math.abs(change) > 999 ? ">999" : Math.abs(change)}%
        </>
      )}
    </span>
  );
}

export function StatCard({
  label,
  value,
  change,
  hint,
  icon,
  accent = "primary",
  tag,
  invert = false,
}: {
  label: string;
  value: string;
  /** Percent change vs previous period; null means "new" (previous was 0). */
  change?: number | null;
  hint?: string;
  icon?: React.ReactNode;
  accent?: keyof typeof ACCENTS;
  /** Shown next to the label, e.g. how exact the number is. */
  tag?: React.ReactNode;
  /** For costs: a drop is good (green) and a rise is bad (red). */
  invert?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex flex-wrap items-center gap-1.5">
          {label}
          {tag}
        </CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{value}</CardTitle>
        {icon && (
          <CardAction>
            <span
              className={cn(
                "flex size-8 items-center justify-center rounded-lg [&_svg]:size-4",
                ACCENTS[accent],
              )}
            >
              {icon}
            </span>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex items-start gap-1.5 text-xs text-muted-foreground">
        {change !== undefined && <ChangeBadge change={change} invert={invert} />}
        {hint && <span className="min-w-0">{hint}</span>}
      </CardContent>
    </Card>
  );
}
