"use client";

import { Popover } from "@base-ui/react/popover";
import { InfoIcon } from "lucide-react";

export function RetentionDate({ store, range }: { store: string; range: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={0}
        aria-label={`Show ${store} retention dates`}
        className="inline-flex cursor-pointer rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-2"
      >
        <InfoIcon className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={6} className="z-50">
          <Popover.Popup initialFocus={false} aria-label={`${store} retention dates`} className="rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow-md">
            {range}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
