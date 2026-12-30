import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddRecipientDialog, AddScheduleDialog } from "@/components/whatsapp/add-dialogs";
import { ConnectionCard } from "@/components/whatsapp/connection-card";
import { RowControls, SendNowButton } from "@/components/whatsapp/row-controls";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { linkedNumber } from "@/lib/whatsapp/auth-state";
import { scheduleLabel } from "@/lib/whatsapp/labels";

// Sending and unlinking are server actions of this page, and each connects to WhatsApp first.
export const maxDuration = 300;

export const metadata: Metadata = { title: "WhatsApp · DailyMattr Growth" };

const DESCRIPTION = "Send the Meta and Google ads numbers to WhatsApp, on a schedule.";

export default function WhatsappPage() {
  return (
    <>
      <PageHeader title="WhatsApp" description={DESCRIPTION} />
      <Suspense
        fallback={
          <div className="space-y-4">
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-52 rounded-xl" />
            <Skeleton className="h-52 rounded-xl" />
          </div>
        }
      >
        <WhatsappSettings />
      </Suspense>
    </>
  );
}

async function WhatsappSettings() {
  // The proxy only lets roles with the WhatsApp section in here.
  if (!(await getCurrentUser())) return null;
  const [phoneNumber, recipients, schedules] = await Promise.all([
    linkedNumber(),
    prisma.whatsappRecipient.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.whatsappSchedule.findMany({ orderBy: [{ frequency: "asc" }, { hour: "asc" }, { createdAt: "asc" }] }),
  ]);

  return (
    <div className="space-y-4">
      <ConnectionCard phoneNumber={phoneNumber} />

      <Card>
        <CardHeader>
          <CardTitle>Numbers</CardTitle>
          <CardDescription>Every number that is switched on gets every report.</CardDescription>
          <CardAction>
            <AddRecipientDialog />
          </CardAction>
        </CardHeader>
        <CardContent className="px-0">
          {recipients.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Name</TableHead>
                  <TableHead>Number</TableHead>
                  <TableHead className="pr-6 text-right">On / off</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recipients.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-6 font-medium">{r.label ?? "—"}</TableCell>
                    <TableCell className="tabular-nums">+{r.number}</TableCell>
                    <TableCell className="pr-6">
                      <RowControls kind="recipient" id={r.id} on={r.active} name={r.label ?? `+${r.number}`} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No numbers yet. The number you link is added by itself.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Schedule</CardTitle>
          <CardDescription>
            Each report has the Overview, Meta Ads and Google Ads numbers: the previous day, and overall up to that day. Meta and
            Google are fetched every day at 9:00 AM, and a report waits for that before it goes out.
          </CardDescription>
          <CardAction className="flex flex-wrap justify-end gap-2">
            <SendNowButton />
            <AddScheduleDialog />
          </CardAction>
        </CardHeader>
        <CardContent className="px-0">
          {schedules.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">When (India time)</TableHead>
                  <TableHead>Last report</TableHead>
                  <TableHead className="pr-6 text-right">On / off</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {schedules.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="pl-6 font-medium">{scheduleLabel(s)}</TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">
                      {s.lastResult ?? "Not sent yet"}
                    </TableCell>
                    <TableCell className="pr-6">
                      <RowControls kind="schedule" id={s.id} on={s.enabled} name={scheduleLabel(s)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No schedule yet, so nothing is sent by itself.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
