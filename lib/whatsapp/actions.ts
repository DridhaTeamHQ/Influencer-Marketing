"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/app/actions";
import { prisma } from "@/lib/prisma";
import { requireSection } from "@/lib/session";
import { errorMessage, indiaToday } from "@/lib/stores/shared";
import { unlinkNumber } from "@/lib/whatsapp/connection";
import { sendReport, timeHasCome } from "@/lib/whatsapp/scheduler";

export type ActionResult = { ok: boolean; message: string };

const recipientSchema = z.object({
  number: z
    .string()
    .transform((typed) => {
      const digits = typed.replace(/[\s()+-]/g, "");
      // Ten digits without a "+" is an Indian mobile number missing its country code.
      return !typed.trim().startsWith("+") && /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : digits;
    })
    .pipe(z.string().regex(/^[1-9]\d{8,14}$/, "Enter the full number with its country code, e.g. +91 98765 43210")),
  label: z.string().trim().max(60).transform((v) => v || null),
});

const scheduleSchema = z
  .object({
    frequency: z.enum(["DAILY", "WEEKLY"]),
    hour: z.coerce.number().int().min(0).max(23),
    weekday: z.coerce.number().int().min(0).max(6).optional(),
  })
  .refine((s) => s.frequency === "DAILY" || s.weekday !== undefined, { path: ["weekday"], message: "Pick a day" });

const formValues = (formData: FormData) =>
  Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

export async function disconnectWhatsapp(): Promise<ActionResult> {
  await requireSection("whatsapp");
  try {
    const told = await unlinkNumber();
    refresh();
    return {
      ok: true,
      message: told ? "WhatsApp disconnected" : "Disconnected here. Also remove it on the phone, under Linked devices.",
    };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}

export async function addRecipient(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireSection("whatsapp");
  const parsed = recipientSchema.safeParse({ number: formData.get("number") ?? "", label: formData.get("label") ?? "" });
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: formValues(formData) };
  const { number, label } = parsed.data;
  if (await prisma.whatsappRecipient.findUnique({ where: { number } })) {
    return { errors: { number: ["This number is already on the list"] }, values: formValues(formData) };
  }
  await prisma.whatsappRecipient.create({ data: { number, label } });
  refresh();
  return { ok: true, message: `+${number} added` };
}

export async function setRecipientActive(id: string, active: boolean) {
  await requireSection("whatsapp");
  await prisma.whatsappRecipient.update({ where: { id }, data: { active } });
  refresh();
}

export async function removeRecipient(id: string) {
  await requireSection("whatsapp");
  await prisma.whatsappRecipient.deleteMany({ where: { id } });
  refresh();
}

export async function addSchedule(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireSection("whatsapp");
  const parsed = scheduleSchema.safeParse(formValues(formData));
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors, values: formValues(formData) };
  const { frequency, hour } = parsed.data;
  const when = { frequency, hour, weekday: frequency === "WEEKLY" ? parsed.data.weekday! : null };
  // A time that has already passed today starts from the next one instead of sending at once.
  await prisma.whatsappSchedule.create({ data: { ...when, lastSentOn: timeHasCome(when) ? indiaToday() : null } });
  refresh();
  return { ok: true, message: "Schedule added" };
}

export async function setScheduleEnabled(id: string, enabled: boolean) {
  await requireSection("whatsapp");
  const schedule = await prisma.whatsappSchedule.findUniqueOrThrow({ where: { id } });
  // Same as adding one: switching it on after today's time waits for the next.
  const skipToday = enabled && timeHasCome(schedule);
  await prisma.whatsappSchedule.update({ where: { id }, data: { enabled, ...(skipToday ? { lastSentOn: indiaToday() } : {}) } });
  refresh();
}

export async function removeSchedule(id: string) {
  await requireSection("whatsapp");
  await prisma.whatsappSchedule.deleteMany({ where: { id } });
  refresh();
}

export async function sendReportNow(): Promise<ActionResult> {
  await requireSection("whatsapp");
  try {
    const { sent, summary } = await sendReport();
    return { ok: sent > 0, message: summary };
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}
