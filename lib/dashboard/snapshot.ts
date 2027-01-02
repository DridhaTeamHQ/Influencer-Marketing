import { decode, encode } from "@/lib/cache";
import { prisma } from "@/lib/prisma";

const prefix = "dashboard-daily:v1:";
const pending = new Map<string, Promise<unknown>>();

/** Shared aggregate reports only. A manual source sync must not change an open reporting day. */
export async function dailySnapshot<T>(day: string, name: string, load: () => Promise<T>): Promise<T> {
  const key = prefix + day + ":" + name;
  const running = pending.get(key);
  if (running) return running as Promise<T>;

  async function read() {
    const id = { platform: "OTHER", key } as const;
    const where = { platform_key: id };
    const saved = await prisma.socialSnapshot.findUnique({ where, select: { data: true } });
    if (typeof saved?.data === "string") return decode<T>(saved.data);

    const value = await load();
    const data = encode(value);
    // Concurrent servers keep whichever report was saved first.
    const inserted = await prisma.socialSnapshot.createMany({
      data: [{ ...id, data, fetchedAt: new Date() }], skipDuplicates: true,
    });
    if (inserted.count) return value;
    const row = await prisma.socialSnapshot.findUniqueOrThrow({ where, select: { data: true } });
    return decode<T>(row.data as string);
  }

  const result = read().finally(() => pending.delete(key));
  pending.set(key, result);
  return result;
}

export function expireDashboardReports(today: string) {
  return prisma.socialSnapshot.deleteMany({
    where: { platform: "OTHER", key: { startsWith: prefix, lt: prefix + today } },
  });
}
