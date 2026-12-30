import { prisma } from "@/lib/prisma";
import { errorMessage, indiaToday } from "@/lib/stores/shared";
import { linkedNumber } from "@/lib/whatsapp/auth-state";
import { sendTexts } from "@/lib/whatsapp/connection";
import { buildAdsReport } from "@/lib/whatsapp/report";

/** The hour (0-23) and weekday (0 = Sunday) in India right now. */
function indiaClock() {
  const now = new Date(Date.now() + 5.5 * 3_600_000);
  return { hour: now.getUTCHours(), weekday: now.getUTCDay() };
}

type When = { frequency: "DAILY" | "WEEKLY"; hour: number; weekday: number | null };

/** Whether today's send time has come. Later the same day still counts, so a missed or failed run is made up for. */
export function timeHasCome({ frequency, hour, weekday }: When) {
  const now = indiaClock();
  return now.hour >= hour && (frequency === "DAILY" || weekday === now.weekday);
}

/** Sends the report to every active number, now. Throws when nobody could be sent anything. */
export async function sendReport() {
  if (!(await linkedNumber())) throw new Error("No WhatsApp number is linked");
  const recipients = await prisma.whatsappRecipient.findMany({ where: { active: true }, orderBy: { createdAt: "asc" } });
  if (!recipients.length) throw new Error("No active numbers to send to");
  const results = await sendTexts(
    recipients.map((r) => r.number),
    await buildAdsReport(),
  );
  const failed = results.flatMap(({ number, error }) =>
    error ? [`${recipients.find((r) => r.number === number)?.label ?? `+${number}`}: ${error}`] : [],
  );
  const sent = results.length - failed.length;
  return { sent, summary: `Sent to ${sent} of ${results.length} numbers${failed.length ? `. ${failed.join("; ")}` : ""}` };
}

/**
 * Sends the report if any schedule is due and hasn't been sent today; schedules due together share one
 * message. Called through the day by Vercel Cron (app/api/cron/whatsapp-report). Null when none is due.
 */
export async function sendDueReport() {
  const today = indiaToday();
  const due = (await prisma.whatsappSchedule.findMany({ where: { enabled: true } })).filter(
    (s) => s.lastSentOn !== today && timeHasCome(s),
  );
  // Each is claimed before sending, in one step: Vercel can run the same cron twice.
  const claimed: typeof due = [];
  for (const schedule of due) {
    const { count } = await prisma.whatsappSchedule.updateMany({
      where: { id: schedule.id, enabled: true, OR: [{ lastSentOn: null }, { lastSentOn: { not: today } }] },
      data: { lastSentOn: today },
    });
    if (count) claimed.push(schedule);
  }
  if (!claimed.length) return null;

  const at = new Date().toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  // updateMany: a schedule may have been deleted while sending.
  const save = (schedule: (typeof due)[number], data: { lastResult: string; lastSentOn?: string | null }) =>
    prisma.whatsappSchedule.updateMany({ where: { id: schedule.id }, data });
  try {
    const { sent, summary } = await sendReport();
    for (const schedule of claimed) await save(schedule, { lastResult: `${at}: ${summary}` });
    return { ok: sent > 0, message: summary };
  } catch (e) {
    // Nobody got it yet, so give the day back: the next run tries again.
    const message = errorMessage(e);
    console.error("[whatsapp] scheduled report failed:", message);
    for (const schedule of claimed) await save(schedule, { lastResult: `${at}: Not sent, trying again. ${message}`, lastSentOn: schedule.lastSentOn });
    return { ok: false, message };
  }
}
