"use client";

import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { useCampaignShown } from "@/components/ads/campaign-filter";
import { TableCell, TableRow } from "@/components/ui/table";

/**
 * A campaign's table row that opens to show the groups inside it (`groupKind`: Meta's ad sets, Google's
 * ad groups or asset groups). `badge` sits beside the name; `cells` are the campaign's other cells;
 * `children` are the group rows. Without groups it's a plain row.
 */
export function CampaignRow({
  name,
  groupCount,
  groupKind = "ad set",
  badge,
  active,
  cells,
  children,
}: {
  name: string;
  groupCount: number;
  groupKind?: string;
  badge?: React.ReactNode;
  /** Running right now, for the Active / Paused filter; null when not known. */
  active?: boolean | null;
  cells: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const shown = useCampaignShown(active);
  if (!shown) return null;
  return (
    <>
      {/* No tint when open: only the groups under it are tinted. */}
      <TableRow className="has-aria-expanded:bg-transparent has-aria-expanded:hover:bg-muted/50">
        <TableCell className={`${badge ? "min-w-88" : "min-w-64"} pl-6 whitespace-normal`}>
          <div className="flex items-start gap-2">
            {groupCount > 0 ? (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="-ml-1 flex cursor-pointer items-start gap-2 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRightIcon
                  aria-hidden
                  className={`mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
                />
                <span>
                  <span className="block font-semibold">{name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {open ? "Hide" : "Show"} {groupCount} {groupCount === 1 ? groupKind : `${groupKind}s`}
                  </span>
                </span>
              </button>
            ) : (
              <span className="block pl-5 font-semibold">{name}</span>
            )}
            {badge}
          </div>
        </TableCell>
        {cells}
      </TableRow>
      {open && children}
    </>
  );
}
