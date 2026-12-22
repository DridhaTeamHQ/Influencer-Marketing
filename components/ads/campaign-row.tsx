"use client";

import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { TableCell, TableRow } from "@/components/ui/table";

/**
 * A campaign's table row that opens to show the ad sets inside it. `cells` are the campaign's own
 * status and number cells; `children` are the ad set rows. Without ad sets it's a plain row.
 */
export function CampaignRow({
  name,
  groupCount,
  cells,
  children,
}: {
  name: string;
  groupCount: number;
  cells: React.ReactNode;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* No tint when open: only the ad sets under it are tinted. */}
      <TableRow className="has-aria-expanded:bg-transparent has-aria-expanded:hover:bg-muted/50">
        <TableCell className="min-w-64 pl-6 whitespace-normal">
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
                  {open ? "Hide" : "Show"} {groupCount} {groupCount === 1 ? "ad set" : "ad sets"}
                </span>
              </span>
            </button>
          ) : (
            <span className="block pl-5 font-semibold">{name}</span>
          )}
        </TableCell>
        {cells}
      </TableRow>
      {open && children}
    </>
  );
}
