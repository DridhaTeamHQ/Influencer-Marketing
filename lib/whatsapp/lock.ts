import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";

const ID = "default";
/** A holder that stops renewing (crashed, or its function was ended) frees the lock after this long. */
const LEASE = 20_000;
const RENEW = 5_000;
/** How long to wait for another connection to finish. */
const PATIENCE = 60_000;

type Purpose = "link" | "send";

async function acquire(owner: string, purpose: Purpose) {
  const now = new Date();
  const data = { owner, purpose, expiresAt: new Date(now.getTime() + LEASE) };
  const { count } = await prisma.whatsappLock.updateMany({
    // A new QR replaces one that was left open: its tab may be long gone.
    where: { id: ID, OR: [{ expiresAt: { lt: now } }, ...(purpose === "link" ? [{ purpose }] : [])] },
    data,
  });
  if (count) return true;
  return (await prisma.whatsappLock.createMany({ data: { id: ID, ...data }, skipDuplicates: true })).count > 0;
}

/**
 * Runs `work` as the only WhatsApp connection of all servers and functions. Its signal aborts when the
 * lock is lost, and then it must let go of the connection.
 */
export async function withWhatsappLock<T>(purpose: Purpose, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const owner = randomUUID();
  const giveUp = Date.now() + PATIENCE;
  while (!(await acquire(owner, purpose))) {
    if (Date.now() > giveUp) throw new Error("WhatsApp is busy with another report or QR code. Try again in a minute.");
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }

  const lost = new AbortController();
  const renew = setInterval(() => {
    prisma.whatsappLock
      .updateMany({ where: { id: ID, owner }, data: { expiresAt: new Date(Date.now() + LEASE) } })
      .then(({ count }) => {
        if (!count) lost.abort(new Error("A new QR code was opened somewhere else."));
      })
      // A failed renewal is tried again before the lease runs out.
      .catch(() => {});
  }, RENEW);
  try {
    return await work(lost.signal);
  } finally {
    clearInterval(renew);
    await prisma.whatsappLock.deleteMany({ where: { id: ID, owner } }).catch(() => {});
  }
}
