import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** A box of its own on the Dashboard, like the insights. */
export function Section({ label, children }: { label: string; children: ReactNode }) {
  return <section aria-label={label} className="mb-4 rounded-xl bg-card p-4 text-sm text-card-foreground ring-1 ring-foreground/10 sm:p-6">{children}</section>;
}

/** Buttons that pick what's shown beside them: on its right, or above it on a phone. The first is picked at the start. */
export function SideTabs({
  label,
  items,
  children,
}: {
  /** What the buttons pick, for screen readers. */
  label: string;
  items: { key: string; label: string; content: ReactNode }[];
  /** Under the picked content, whichever it is. */
  children?: ReactNode;
}) {
  return (
    <Tabs
      defaultValue={items[0]?.key}
      orientation="vertical"
      className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_13rem] lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-6"
    >
      <TabsList aria-label={label} className="grid w-full grid-cols-2 items-stretch gap-2 bg-transparent p-0 md:order-last md:grid-cols-1">
        {items.map((item) => (
          <TabsTrigger
            key={item.key}
            value={item.key}
            className="h-auto min-h-11 cursor-pointer border-border px-3 py-2 text-left whitespace-normal hover:bg-muted data-active:border-foreground data-active:bg-foreground data-active:text-background data-active:hover:bg-foreground dark:data-active:border-foreground dark:data-active:bg-foreground dark:data-active:text-background dark:data-active:hover:text-background"
          >
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="min-w-0">
        {items.map((item) => (
          <TabsContent key={item.key} value={item.key}>
            {item.content}
          </TabsContent>
        ))}
        {children}
      </div>
    </Tabs>
  );
}
