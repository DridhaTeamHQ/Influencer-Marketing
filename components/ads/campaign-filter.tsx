"use client";

import { createContext, useContext, useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Show = "all" | "active" | "paused";
const ShowContext = createContext<Show>("all");

/** Whether a campaign's row is shown; one whose state isn't known only shows under "All". */
export function useCampaignShown(active: boolean | null | undefined) {
  const show = useContext(ShowContext);
  return show === "all" || (active != null && active === (show === "active"));
}

/** Active or paused campaigns only, for the table inside. Without both kinds there's nothing to pick, so no buttons. */
export function CampaignFilter({ states, children }: { states: (boolean | null | undefined)[]; children: React.ReactNode }) {
  const [show, setShow] = useState<Show>("all");
  const useful = states.includes(true) && states.includes(false);
  return (
    <ShowContext value={useful ? show : "all"}>
      {useful && (
        <Tabs value={show} onValueChange={(v) => setShow(v as Show)} className="mb-3 px-6">
          <TabsList aria-label="Campaign status">
            <TabsTrigger value="all" className="px-2.5">All</TabsTrigger>
            <TabsTrigger value="active" className="px-2.5">Active</TabsTrigger>
            <TabsTrigger value="paused" className="px-2.5">Paused</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {children}
    </ShowContext>
  );
}

/** Rows of one campaign, hidden when the filter leaves it out. */
export function CampaignRows({ active, children }: { active: boolean | null | undefined; children: React.ReactNode }) {
  return useCampaignShown(active) ? children : null;
}
