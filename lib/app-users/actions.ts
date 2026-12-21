"use server";

import { syncAppUsers, type AppUsersSyncResult } from "@/lib/app-users/sync";
import { requireSection } from "@/lib/session";

/** "Sync now" on the App Users page: reads every user from the DailyMattr admin API again. */
export async function syncAppUsersNow(): Promise<AppUsersSyncResult> {
  await requireSection("appUsers");
  return syncAppUsers("full");
}
