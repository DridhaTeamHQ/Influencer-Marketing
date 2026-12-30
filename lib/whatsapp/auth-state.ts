import { BufferJSON, initAuthCreds, proto, type AuthenticationState, type SignalDataSet, type SignalDataTypeMap } from "baileys";
import { prisma } from "@/lib/prisma";
import { decrypt, encrypt } from "@/lib/social/token-crypto";

/**
 * Baileys' login for the linked number, kept in the database so later connections need no QR.
 * Everything is encrypted: whoever has these can send messages as the number.
 *
 * All keys are read at once and then served from memory, since the database can be a slow round trip
 * away from the function; every change is written straight through.
 */
const ID = "default";

const pack = (value: unknown) => encrypt(JSON.stringify(value, BufferJSON.replacer));
const unpack = (text: string): unknown => JSON.parse(decrypt(text), BufferJSON.reviver);

/** Only needed to read other people's polls, edits and comments, and one is made per message received. */
const SKIPPED_TYPES = new Set(["message-secret"]);

export type Login = {
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  /** Stores a newly scanned login in place of any older one. Nothing of it is written before this. */
  saveAs: (phoneNumber: string) => Promise<void>;
  /** Resolves once every write so far is in the database. */
  settled: () => Promise<void>;
};

type KeyRow = { type: string; id: string; value: string };

function makeLogin(creds: AuthenticationState["creds"], rows: KeyRow[], stored: boolean): Login {
  const keys = new Map<string, Map<string, string>>();
  const ofType = (type: string) => keys.get(type) ?? keys.set(type, new Map()).get(type)!;
  for (const { type, id, value } of rows) ofType(type).set(id, value);

  // One write after another, so an older value never lands last.
  let queue: Promise<unknown> = Promise.resolve();
  const write = (task: () => Promise<unknown>) => {
    const done = queue.then(task).then(() => {});
    queue = done.catch((e: unknown) => console.error("[whatsapp] saving the login failed:", e));
    return done;
  };

  return {
    state: {
      creds,
      keys: {
        get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
          const found: { [id: string]: SignalDataTypeMap[T] } = {};
          for (const id of ids) {
            const text = ofType(type).get(id);
            if (text === undefined) continue;
            const data = unpack(text);
            found[id] = (
              type === "app-state-sync-key" ? proto.Message.AppStateSyncKeyData.fromObject(data as object) : data
            ) as SignalDataTypeMap[T];
          }
          return found;
        },
        async set(data: SignalDataSet) {
          const removed: { type: string; id: string }[] = [];
          const saved: KeyRow[] = [];
          for (const [type, values] of Object.entries(data)) {
            if (SKIPPED_TYPES.has(type)) continue;
            for (const [id, value] of Object.entries(values ?? {})) {
              removed.push({ type, id });
              if (value == null) ofType(type).delete(id);
              else {
                const text = pack(value);
                ofType(type).set(id, text);
                saved.push({ type, id, value: text });
              }
            }
          }
          if (!stored || !removed.length) return;
          const types = [...new Set(removed.map((r) => r.type))];
          // All or nothing: half-saved keys would break the encrypted chats.
          await write(() =>
            prisma.$transaction([
              ...types.map((type) =>
                prisma.whatsappKey.deleteMany({ where: { type, id: { in: removed.filter((r) => r.type === type).map((r) => r.id) } } }),
              ),
              prisma.whatsappKey.createMany({ data: saved }),
            ]),
          );
        },
      },
    },
    async saveCreds() {
      if (!stored) return;
      const value = pack(creds);
      // updateMany: the number may just have been unlinked, and that must stick.
      await write(() => prisma.whatsappAuth.updateMany({ where: { id: ID }, data: { creds: value } }));
    },
    async saveAs(phoneNumber) {
      stored = true;
      const value = pack(creds);
      const all = [...keys].flatMap(([type, values]) => [...values].map(([id, text]) => ({ type, id, value: text })));
      await write(() =>
        prisma.$transaction([
          prisma.whatsappKey.deleteMany(),
          prisma.whatsappKey.createMany({ data: all }),
          prisma.whatsappAuth.upsert({
            where: { id: ID },
            create: { id: ID, creds: value, phoneNumber },
            update: { creds: value, phoneNumber },
          }),
        ]),
      );
    },
    async settled() {
      await queue;
    },
  };
}

/** An empty login, to be filled by scanning a QR. */
export const newLogin = () => makeLogin(initAuthCreds(), [], false);

/** The linked number's login, or null when none is linked. */
export async function savedLogin() {
  const [row, rows] = await Promise.all([prisma.whatsappAuth.findUnique({ where: { id: ID } }), prisma.whatsappKey.findMany()]);
  if (!row) return null;
  let creds: AuthenticationState["creds"];
  try {
    creds = unpack(row.creds) as AuthenticationState["creds"];
  } catch {
    throw new Error("The saved WhatsApp login can't be opened here: this server's AUTH_SECRET isn't the one it was linked with.");
  }
  return makeLogin(creds, rows, true);
}

/** The linked number, digits only, or null. */
export async function linkedNumber() {
  return (await prisma.whatsappAuth.findUnique({ where: { id: ID }, select: { phoneNumber: true } }))?.phoneNumber ?? null;
}

export async function deleteLogin() {
  await prisma.$transaction([prisma.whatsappKey.deleteMany(), prisma.whatsappAuth.deleteMany()]);
}
