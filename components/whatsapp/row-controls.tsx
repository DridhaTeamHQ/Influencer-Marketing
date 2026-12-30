"use client";

import { useOptimistic, useTransition } from "react";
import { SendIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { removeRecipient, removeSchedule, sendReportNow, setRecipientActive, setScheduleEnabled } from "@/lib/whatsapp/actions";

const failed = () => toast.add({ title: "That didn't work. Refresh and try again.", type: "error" });

/** The on/off switch and delete button of one number or one schedule. */
export function RowControls({ kind, id, on, name }: { kind: "recipient" | "schedule"; id: string; on: boolean; name: string }) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(on);

  function toggle(next: boolean) {
    startTransition(async () => {
      setShown(next);
      try {
        await (kind === "recipient" ? setRecipientActive(id, next) : setScheduleEnabled(id, next));
      } catch {
        failed();
      }
    });
  }

  function remove() {
    startTransition(async () => {
      try {
        await (kind === "recipient" ? removeRecipient(id) : removeSchedule(id));
        toast.add({ title: `${name} removed` });
      } catch {
        failed();
      }
    });
  }

  return (
    <div className="flex items-center justify-end gap-3">
      <Switch checked={shown} disabled={pending} onCheckedChange={toggle} aria-label={`${name}: on or off`} />
      <Button variant="ghost" size="icon-sm" disabled={pending} onClick={remove} aria-label={`Remove ${name}`}>
        <Trash2Icon />
      </Button>
    </div>
  );
}

export function SendNowButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          try {
            const { ok, message } = await sendReportNow();
            toast.add({ title: message, type: ok ? "success" : "error" });
          } catch {
            failed();
          }
        })
      }
    >
      {pending ? <Spinner /> : <SendIcon data-icon="inline-start" />}
      Send now
    </Button>
  );
}
