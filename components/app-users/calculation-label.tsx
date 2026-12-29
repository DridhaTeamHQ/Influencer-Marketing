"use client";

import { Popover } from "@base-ui/react/popover";
import { InfoIcon } from "lucide-react";
import type { Accuracy } from "@/lib/stores/stats";
import { cn } from "@/lib/utils";

export type Calculation = {
  title: string;
  /** What the numbers below are, e.g. which day. */
  intro?: string;
  /** Added up from top to bottom; the last one is the result. `detail`: where that number comes from. */
  rows: { label: string; value: string; detail?: string }[];
  note: string;
};

/** Whether the number is the store's own, that number with some left out, or worked out here. */
const LABELS: Record<Accuracy, { text: string; className: string }> = {
  exact: { text: "Official", className: "bg-primary/10 text-primary dark:bg-primary/30 dark:text-primary-foreground" },
  partial: { text: "Partial", className: "bg-chart-4/25 text-foreground" },
  estimate: { text: "Estimate", className: "bg-muted text-foreground" },
};

/** "Official ⓘ" next to a number: opens where it comes from, on hover, click or tap. */
export function CalculationLabel({ accuracy, title, intro, rows, note }: Calculation & { accuracy: Accuracy }) {
  const { text, className } = LABELS[accuracy];
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={100}
        aria-label={`${text}. ${title}`}
        className={cn(
          "inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50",
          className,
        )}
      >
        {text}
        <InfoIcon className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={6} collisionPadding={12} className="isolate z-50">
          <Popover.Popup className="max-h-(--available-height) w-76 max-w-[calc(100vw-1.5rem)] overflow-y-auto space-y-2.5 rounded-lg bg-popover p-4 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
            <Popover.Title className="font-medium">{title}</Popover.Title>
            {intro && <p className="text-muted-foreground">{intro}</p>}
            <dl>
              {rows.map((row) => (
                <div key={row.label} className="py-1 last:mt-1 last:border-t last:pt-2 last:font-semibold">
                  <div className="flex justify-between gap-4 tabular-nums">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                  {row.detail && <dd className="text-xs text-muted-foreground tabular-nums">{row.detail}</dd>}
                </div>
              ))}
            </dl>
            <Popover.Description className="text-xs text-muted-foreground">{note}</Popover.Description>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
