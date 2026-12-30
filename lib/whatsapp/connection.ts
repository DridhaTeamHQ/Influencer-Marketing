import makeWASocket, { DisconnectReason, isJidBroadcast, isJidGroup, isJidNewsletter, type WASocket } from "baileys";
import { prisma } from "@/lib/prisma";
import { errorMessage } from "@/lib/stores/shared";
import { deleteLogin, newLogin, savedLogin, type Login } from "@/lib/whatsapp/auth-state";
import { withWhatsappLock } from "@/lib/whatsapp/lock";

/**
 * WhatsApp through a linked device (like WhatsApp Web), made for serverless: a QR is scanned once and
 * the login saved, then each report connects, sends and disconnects. Nothing stays running in between.
 */
const CONNECT_TIMEOUT = 45_000;
const MAX_ATTEMPTS = 4;
/** WhatsApp answers a message within a second or two; without an answer it isn't counted as sent. */
const ACK_TIMEOUT = 20_000;
/** A short gap between numbers: WhatsApp blocks accounts that send in bursts. */
const GAP = 1_500;
/** Stay a moment after sending: a phone that couldn't read the message asks for it again. */
const LINGER = 6_000;
/** The first connection also exchanges keys with the phone, which shows "logging in" until it's done. */
const LINK_LINGER = 12_000;
/** Functions end at 300 seconds: stop starting new messages well before. */
const SEND_BUDGET = 200_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Baileys logs every protocol step, keys included; only its errors are worth keeping.
const logger = {
  level: "error",
  child: () => logger,
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error(_details: unknown, message?: string) {
    if (message) console.error("[whatsapp]", message);
  },
};

type OpenOptions = { signal: AbortSignal; onQr?: (qr: string) => void; onScanned?: () => void };

/** One try: resolves with null once connected, or with the code WhatsApp closed the connection with. */
function outcome(sock: WASocket, { signal, onQr }: OpenOptions) {
  return new Promise<number | null>((resolve, reject) => {
    // While a QR is up Baileys itself stops when it runs out, so only a silent connection is cut off.
    let timer = setTimeout(() => resolve(DisconnectReason.timedOut), CONNECT_TIMEOUT);
    const aborted = () => reject(signal.reason);
    signal.addEventListener("abort", aborted, { once: true });
    sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        clearTimeout(timer);
        timer = setTimeout(() => resolve(DisconnectReason.timedOut), 90_000);
        onQr?.(qr);
      }
      if (connection !== "open" && connection !== "close") return;
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
      const error = lastDisconnect?.error as { output?: { statusCode?: number } } | undefined;
      resolve(connection === "open" ? null : (error?.output?.statusCode ?? DisconnectReason.connectionLost));
    });
  });
}

async function close(sock: WASocket, login: Login) {
  await Promise.resolve(sock.end(undefined)).catch(() => {});
  await login.settled();
}

async function open(login: Login, options: OpenOptions): Promise<WASocket> {
  for (let attempt = 1; ; attempt++) {
    options.signal.throwIfAborted();
    const sock = makeWASocket({
      auth: login.state,
      logger,
      // The phone keeps getting its own notifications, and no chat history is copied here.
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      // Groups, channels and statuses that came in since last time have nothing to do with reports.
      shouldIgnoreJid: (jid) => !!(isJidGroup(jid) || isJidBroadcast(jid) || isJidNewsletter(jid)),
    });
    sock.ev.on("creds.update", () => void login.saveCreds().catch(() => {}));

    let code: number | null;
    try {
      code = await outcome(sock, options);
    } catch (e) {
      await close(sock, login);
      throw e;
    }
    if (code === null) return sock;
    await close(sock, login);

    const linked = !!login.state.creds.me;
    if (code === DisconnectReason.loggedOut || code === DisconnectReason.forbidden) {
      await deleteLogin();
      throw new Error(
        code === DisconnectReason.forbidden
          ? "WhatsApp refused this number. Check WhatsApp on the phone, then link it again."
          : "The number was unlinked from the phone. Link it again with a new QR code.",
      );
    }
    if (!linked) throw new Error(options.onQr ? "The QR code expired. Connect again to get a new one." : "WhatsApp didn't answer. Try again.");
    if (attempt >= MAX_ATTEMPTS) throw new Error("Couldn't connect to WhatsApp. Try again in a few minutes.");
    // WhatsApp always asks for a restart right after a scan; anything else gets a pause first.
    if (code === DisconnectReason.restartRequired) options.onScanned?.();
    else await sleep(2_000 * attempt);
  }
}

/** Shows QR codes through `onQr` until one is scanned, saves the login and returns the number. */
export function linkNumber({ signal, onQr, onScanned }: { signal: AbortSignal; onQr: (qr: string) => void; onScanned: () => void }) {
  return withWhatsappLock("link", async (lost) => {
    const login = newLogin();
    const sock = await open(login, { signal: AbortSignal.any([signal, lost]), onQr, onScanned });
    try {
      const number = sock.user?.id.split(/[:@]/)[0];
      if (!number) throw new Error("WhatsApp didn't say which number was linked. Try again.");
      await login.saveAs(number);
      // The linked number gets the reports too; it can be removed like any other.
      await prisma.whatsappRecipient.upsert({ where: { number }, create: { number, label: "Linked number" }, update: {} });
      await sleep(LINK_LINGER);
      return number;
    } finally {
      await close(sock, login);
    }
  });
}

/** Unlinks the number. False when WhatsApp couldn't be told, so it's still in the phone's linked devices. */
export function unlinkNumber() {
  return withWhatsappLock("send", async (signal) => {
    let told = false;
    try {
      const login = await savedLogin();
      if (login) {
        const sock = await open(login, { signal });
        await sock.logout();
        await sleep(1_000);
        await close(sock, login);
        told = true;
      }
    } catch (e) {
      console.error("[whatsapp] unlinking on the phone failed:", errorMessage(e));
    }
    await deleteLogin();
    return told;
  });
}

/** WhatsApp's answers to sent messages, by message id: null when accepted, else its error code. */
function collectAcks(sock: WASocket) {
  const acks = new Map<string, string | null>();
  sock.ws.on("CB:ack,class:message", ({ attrs }: { attrs: Record<string, string> }) => {
    if (attrs.id) acks.set(attrs.id, attrs.error ?? null);
  });
  return async (id: string) => {
    for (const until = Date.now() + ACK_TIMEOUT; Date.now() < until; await sleep(200)) {
      const error = acks.get(id);
      if (error === null) return;
      if (error !== undefined) throw new Error(`WhatsApp rejected the message (${error})`);
    }
    throw new Error("WhatsApp didn't confirm the message");
  };
}

/**
 * Sends one text to each number over a single connection. Throws only when nothing was sent (no number
 * linked, can't connect); otherwise says for each number what went wrong, or null.
 */
export function sendTexts(numbers: string[], text: string) {
  return withWhatsappLock("send", async (signal) => {
    const login = await savedLogin();
    if (!login) throw new Error("No WhatsApp number is linked");
    const sock = await open(login, { signal });
    const results: { number: string; error: string | null }[] = [];
    try {
      const accepted = collectAcks(sock);
      const stopAt = Date.now() + SEND_BUDGET;
      for (const [i, number] of numbers.entries()) {
        try {
          if (i) await sleep(GAP);
          signal.throwIfAborted();
          if (Date.now() > stopAt) throw new Error("Ran out of time");
          const [match] = (await sock.onWhatsApp(number)) ?? [];
          if (!match?.exists) throw new Error("Not on WhatsApp");
          const message = await sock.sendMessage(match.jid, { text });
          if (!message?.key.id) throw new Error("WhatsApp didn't confirm the message");
          await accepted(message.key.id);
          results.push({ number, error: null });
        } catch (e) {
          results.push({ number, error: errorMessage(e) });
        }
      }
      if (results.some((r) => !r.error)) await sleep(LINGER);
      return results;
    } finally {
      await close(sock, login);
    }
  });
}
