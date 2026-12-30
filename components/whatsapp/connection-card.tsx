"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { routes } from "@/lib/routes";
import { disconnectWhatsapp } from "@/lib/whatsapp/actions";
import type { LinkEvent } from "@/lib/whatsapp/labels";

/** Where linking stands; null when it isn't running. */
type Linking = { step: "starting" } | { step: "qr"; image: string } | { step: "finishing" } | null;

const BADGES = {
  linked: { label: "Linked", className: "bg-primary/10 text-primary dark:bg-primary/30 dark:text-primary-foreground" },
  starting: { label: "Connecting", className: "bg-muted text-foreground" },
  qr: { label: "Waiting for scan", className: "bg-chart-3/10 text-chart-3" },
  finishing: { label: "Finishing", className: "bg-muted text-foreground" },
  none: { label: "Not linked", className: "bg-muted text-muted-foreground" },
};

/** Calls `onEvent` for each line of the link route's answer, until it ends. */
async function readEvents(response: Response, onEvent: (event: LinkEvent) => void) {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const lines = (rest + value).split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line) onEvent(JSON.parse(line) as LinkEvent);
  }
}

export function ConnectionCard({ phoneNumber }: { phoneNumber: string | null }) {
  const router = useRouter();
  const [linking, setLinking] = useState<Linking>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const request = useRef<AbortController | null>(null);

  // Leaving the page gives up on a QR nobody scanned.
  useEffect(() => () => request.current?.abort(), []);

  async function connect() {
    const abort = new AbortController();
    request.current = abort;
    setError(null);
    setLinking({ step: "starting" });
    let ended = false;
    try {
      const response = await fetch(`${routes.whatsapp}/link`, { method: "POST", signal: abort.signal });
      if (!response.ok || !response.body) throw new Error();
      await readEvents(response, (event) => {
        if (event.type === "qr") setLinking({ step: "qr", image: event.image });
        if (event.type === "scanned") setLinking({ step: "finishing" });
        if (event.type === "linked") {
          ended = true;
          toast.add({ title: `+${event.phoneNumber} linked`, type: "success" });
          router.refresh();
        }
        if (event.type === "error") {
          ended = true;
          setError(event.message);
        }
      });
      if (!ended) throw new Error();
    } catch {
      if (!abort.signal.aborted) {
        setError("The connection was cut off. If the phone shows a new linked device, refresh this page; otherwise try again.");
      }
    }
    if (request.current === abort) setLinking(null);
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    setLinking(null);
  }

  function disconnect() {
    setConfirmOpen(false);
    startTransition(async () => {
      try {
        const { ok, message } = await disconnectWhatsapp();
        toast.add({ title: message, type: ok ? undefined : "error" });
      } catch {
        toast.add({ title: "That didn't work. Refresh and try again.", type: "error" });
      }
    });
  }

  const badge = BADGES[linking?.step ?? (phoneNumber ? "linked" : "none")];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Connection
          <Badge variant="secondary" className={badge.className}>
            <span className="size-1.5 rounded-full bg-current" />
            {badge.label}
          </Badge>
        </CardTitle>
        <CardDescription>
          {phoneNumber
            ? `Reports are sent from +${phoneNumber}. It stays linked, so there's no QR to scan again.`
            : "Scan a QR code once with the WhatsApp number that should send the reports."}
        </CardDescription>
        <CardAction>
          {linking ? (
            linking.step !== "finishing" && (
              <Button variant="outline" onClick={cancel}>
                Cancel
              </Button>
            )
          ) : phoneNumber ? (
            <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
              <DialogTrigger render={<Button variant="outline" disabled={pending} />}>
                {pending && <Spinner />}
                Disconnect
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Disconnect +{phoneNumber}?</DialogTitle>
                  <DialogDescription>
                    Reports stop until a number is linked again with a new QR code. Your numbers and schedules are kept.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" />}>Keep it</DialogClose>
                  <Button variant="destructive" onClick={disconnect}>
                    Disconnect
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          ) : (
            <Button onClick={() => void connect()}>Connect</Button>
          )}
        </CardAction>
      </CardHeader>

      {(error || linking) && (
        <CardContent aria-live="polite">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {linking && linking.step !== "qr" && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner />
              {linking.step === "starting" ? "Talking to WhatsApp…" : "Scanned. Finishing on the phone, keep this page open…"}
            </p>
          )}
          {linking?.step === "qr" && (
            <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
              {/* eslint-disable-next-line @next/next/no-img-element -- a data URL made on the server */}
              <img src={linking.image} alt="WhatsApp QR code to scan" width={264} height={264} className="rounded-lg bg-white" />
              <ol className="list-decimal space-y-1.5 pl-4 text-sm text-muted-foreground">
                <li>Open WhatsApp on the phone.</li>
                <li>Go to Settings, then Linked devices.</li>
                <li>Tap Link a device and scan this code.</li>
              </ol>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
