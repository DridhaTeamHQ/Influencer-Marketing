import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { ChangeBadge } from "@/components/analytics/stat-card";
import { NotesInfo } from "@/components/stores/accuracy-badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * A result in the strip: the value and, under it, how it changed, or the hint when there is no
 * earlier period to compare with. Inside a button, so only spans.
 */
export function ResultValue({
  value,
  change,
  invert,
  hint,
  aside,
}: {
  value: string;
  /** Percent change from the period before; null means "new", undefined that there's nothing to compare with. */
  change?: number | null;
  /** For costs: a drop is good. */
  invert?: boolean;
  hint?: string;
  /** A remark after the hint, where there's room: the panel says it too. */
  aside?: string;
}) {
  return (
    <span className="flex items-center gap-3 sm:flex-col sm:items-start sm:gap-2">
      <span className="order-last text-lg font-semibold tabular-nums sm:order-none sm:text-xl lg:text-2xl">{value}</span>
      <span className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-xs text-muted-foreground sm:justify-start sm:max-lg:text-[11px]">
        {change !== undefined ? <ChangeBadge change={change} invert={invert} /> : hint && <span>{hint}</span>}
        {aside && <span className="sm:max-lg:hidden">{aside}</span>}
      </span>
    </span>
  );
}

export function ResultLoading() {
  return (
    <span className="flex items-center gap-2 sm:flex-col sm:items-start">
      <Skeleton className="h-7 w-20" />
      <Skeleton className="hidden h-5 w-24 sm:block" />
    </span>
  );
}

/** What the picked result comes down to, in a sentence, and the page with the rest of it. */
export function PanelHeader({
  title,
  description,
  notes = [],
  href,
  page,
}: {
  title: string;
  /** What the panel shows, e.g. the chart's title. */
  description?: string;
  notes?: string[];
  href: string;
  /** The name of the page `href` opens. */
  page: string;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3 sm:flex-nowrap">
      <div className="min-w-0 space-y-1">
        <h2 className="font-heading text-base leading-snug font-medium">
          {title} <NotesInfo label="How this is counted" notes={notes} />
        </h2>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      <Button variant="outline" size="sm" className="shrink-0" nativeButton={false} render={<Link href={href} />}>
        Open {page}
        <ArrowRightIcon data-icon="inline-end" />
      </Button>
    </div>
  );
}

/** The main thing with a column beside it, below it when there's no room. The column fits a small table. */
export const SPLIT = "grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] xl:gap-8";

/** The chart and the numbers behind it. */
export function PanelBody({ chart, children }: { chart: ReactNode; children: ReactNode }) {
  return (
    <div className={SPLIT}>
      <div className="min-w-0">{chart}</div>
      <div className="min-w-0 space-y-6">{children}</div>
    </div>
  );
}

/** In place of a chart or table when the dates have no numbers. */
export function NoData({ children }: { children: ReactNode }) {
  return <p className="py-16 text-center text-muted-foreground">{children}</p>;
}

export type Fact = {
  label: string;
  value: string;
  /** Its part of the whole, e.g. "42%". */
  share?: string;
  change?: number | null;
  /** A remark on a line of its own. */
  detail?: string;
};

/** A few numbers with their names: side by side below a chart, one per line next to it. */
export function Facts({ items }: { items: Fact[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:block lg:divide-y">
      {items.map((fact) => (
        <div key={fact.label} className="lg:grid lg:grid-cols-[1fr_auto] lg:gap-x-4 lg:py-2.5 lg:first:pt-0 lg:last:pb-0">
          <dt className="text-xs text-muted-foreground lg:text-sm">{fact.label}</dt>
          <dd className="flex items-center gap-1.5 font-semibold tabular-nums">
            {fact.value}
            {fact.share && <span className="font-normal text-muted-foreground">{fact.share}</span>}
            {fact.change !== undefined && <ChangeBadge change={fact.change} />}
          </dd>
          {fact.detail && <dd className="text-xs text-muted-foreground">{fact.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function PanelLoading() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-6 w-64 max-w-full" />
      <div className={SPLIT}>
        <Skeleton className="h-64" />
        <Skeleton className="h-40" />
      </div>
    </div>
  );
}
