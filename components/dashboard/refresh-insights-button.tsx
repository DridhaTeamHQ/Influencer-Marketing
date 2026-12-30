"use client";

import { useTransition } from "react";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { refreshInsights } from "@/lib/dashboard/actions";
import { cn } from "@/lib/utils";

/** Has the AI write the insights again from the newest numbers. */
export function RefreshInsightsButton() {
  const [pending, startTransition] = useTransition();

  function refresh() {
    startTransition(async () => {
      const result = await refreshInsights().catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "Try again." }));
      if (!result.ok) toast.add({ title: "Insights not updated", description: result.error });
    });
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-sm" onClick={refresh} disabled={pending} aria-label="Write the insights again with AI" />}
      >
        <RefreshCwIcon className={cn(pending && "animate-spin")} />
      </TooltipTrigger>
      <TooltipContent>{pending ? "AI is reading the numbers…" : "Write again with AI"}</TooltipContent>
    </Tooltip>
  );
}
