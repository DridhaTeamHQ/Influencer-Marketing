"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { syncAppUsersNow } from "@/lib/app-users/actions";
import { cn } from "@/lib/utils";

/** Reads every app user from the DailyMattr admin API again (a few seconds). */
export function AppUsersSyncButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function sync() {
    startTransition(async () => {
      const result = await syncAppUsersNow().catch((e: unknown) => ({
        ok: false as const,
        error: e instanceof Error ? e.message : "Try again.",
      }));
      if (result.ok) {
        toast.add({
          title: "App users synced",
          description: `Read ${result.read.toLocaleString("en")} users, ${result.added.toLocaleString("en")} new${result.removed ? `, ${result.removed.toLocaleString("en")} no longer in the CMS removed` : ""}.`,
          type: "success",
        });
        router.refresh();
      } else {
        toast.add({ title: "Couldn’t sync app users", description: result.error, type: "error" });
      }
    });
  }

  return (
    <Button variant="outline" size="sm" onClick={sync} disabled={pending}>
      <RefreshCwIcon data-icon="inline-start" className={cn(pending && "animate-spin")} />
      {pending ? "Syncing…" : "Sync now"}
    </Button>
  );
}
