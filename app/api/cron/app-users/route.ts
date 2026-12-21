import { syncAppUsers } from "@/lib/app-users/sync";

export const maxDuration = 120;

/** Daily full read of the app users; the App Users page also reads the newest ones when opened. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not configured on the server" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await syncAppUsers("full");
  return Response.json(result, { status: result.ok ? 200 : 502 });
}
