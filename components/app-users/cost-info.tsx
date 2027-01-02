"use client";

import { Popover } from "@base-ui/react/popover";
import { InfoIcon } from "lucide-react";

export function CostInfo({ children }: { children: React.ReactNode }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={0}
        aria-label="How cost per app user is calculated"
        className="inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-2"
      >
        <InfoIcon className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={6} className="z-50">
          <Popover.Popup
            initialFocus={false}
            className="max-h-[var(--available-height)] w-[min(22rem,calc(100vw-2rem))] space-y-3 overflow-auto rounded-lg border bg-popover p-4 text-left text-xs leading-relaxed font-normal whitespace-normal text-popover-foreground shadow-lg"
          >
            <Popover.Title className="text-sm font-semibold">Cost per app user</Popover.Title>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
