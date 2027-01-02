"use server";

import { revalidatePath } from "next/cache";
import { readInsights, writeInsights } from "@/lib/dashboard/insights";
import { routes } from "@/lib/routes";
import { requireSection } from "@/lib/session";
import { dashboardDay } from "./report-day";
import { errorMessage } from "@/lib/stores/shared";

/** Each press is a paid call to OpenAI, and the numbers don't change faster than this. */
const MIN_AGE = 5 * 60_000;

/** The refresh button on the Dashboard's insights. */
export async function refreshInsights() {
  // They are about downloads, app users and ad spend: only for logins that can open those pages.
  await requireSection("stores");
  await requireSection("ads");
  await requireSection("appUsers");
  try {
    const saved = await readInsights();
    if (!saved.error && saved.writtenAt && Date.now() - saved.writtenAt.getTime() < MIN_AGE) {
      return { ok: false as const, error: "These were written less than 5 minutes ago." };
    }
    const { error } = await writeInsights(dashboardDay());
    revalidatePath(routes.dashboard);
    return error ? { ok: false as const, error } : { ok: true as const };
  } catch (e) {
    // Thrown errors lose their message in production, so hand it back as data.
    return { ok: false as const, error: errorMessage(e) };
  }
}
