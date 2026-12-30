"use client";

import type { ReactNode } from "react";
import { Tabs } from "@base-ui/react/tabs";
import { cn } from "@/lib/utils";

/**
 * The Dashboard as one box: a strip with a result per area, and what's behind the picked one
 * underneath. Everything comes with the page, so picking another result is instant.
 *
 * On its dark background the app's chart colors are hard to tell from it or from each other, so here
 * they are slightly different shades: iOS / App Store lighter, Android / Google Play darker.
 */
export function ResultTabs({ defaultValue, children }: { defaultValue: string; children: ReactNode }) {
  return (
    <Tabs.Root
      data-slot="result-tabs"
      defaultValue={defaultValue}
      className="overflow-hidden rounded-xl bg-card text-sm text-card-foreground ring-1 ring-foreground/10 dark:[--chart-1:#3f73f7] dark:[--chart-2:#00a870] dark:[--chart-3:#d08700]"
    >
      {children}
    </Tabs.Root>
  );
}

/** Equal columns, however many results the login may see; one below the other on a phone. */
export function ResultTabList({ children }: { children: ReactNode }) {
  return (
    <Tabs.List aria-label="Results" className="grid sm:auto-cols-fr sm:grid-flow-col">
      {children}
    </Tabs.List>
  );
}

/** `children` is the result's value (ResultValue). The picked one joins the panel below, like a folder tab. */
export function ResultTab({ value, label, children }: { value: string; label: string; children: ReactNode }) {
  return (
    <Tabs.Tab
      value={value}
      className={cn(
        "group/result relative flex cursor-pointer items-center justify-between gap-3 border-b bg-muted/50 px-4 py-3 text-left transition-colors outline-none hover:bg-muted",
        "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
        "sm:flex-col sm:items-start sm:justify-start sm:gap-1 sm:border-r sm:px-2.5 sm:py-4 sm:last:border-r-0 lg:px-5",
        "data-active:bg-card sm:data-active:border-b-transparent",
        // The line that marks the picked result: on its left on a phone, else on top.
        "before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-foreground before:opacity-0 data-active:before:opacity-100 sm:before:inset-x-0 sm:before:bottom-auto sm:before:h-0.5 sm:before:w-auto",
      )}
    >
      <span className="text-muted-foreground group-data-active/result:text-foreground sm:text-xs lg:text-sm">{label}</span>
      {children}
    </Tabs.Tab>
  );
}

export function ResultPanel({ value, children }: { value: string; children: ReactNode }) {
  return (
    <Tabs.Panel value={value} className="p-4 outline-none sm:p-6">
      {children}
    </Tabs.Panel>
  );
}
