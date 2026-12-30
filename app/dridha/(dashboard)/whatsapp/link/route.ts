import type { NextRequest } from "next/server";
import QRCode from "qrcode";
import { requestCanAccess } from "@/lib/auth";
import { errorMessage } from "@/lib/stores/shared";
import { linkNumber } from "@/lib/whatsapp/connection";
import type { LinkEvent } from "@/lib/whatsapp/labels";

export const maxDuration = 300;
/** Give up on an unscanned QR well before the function is ended. */
const TIME_LIMIT = 240_000;

/**
 * Links a number. The answer is one JSON event per line for as long as it takes: this one request holds
 * the WhatsApp connection, because the next request may reach another function.
 */
export async function POST(request: NextRequest) {
  if (!(await requestCanAccess(request, "whatsapp"))) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const left = new AbortController();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: LinkEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // The page was closed; `cancel` below stops an unscanned QR.
        }
      };
      const expired = setTimeout(() => left.abort(new Error("The QR code expired. Connect again to get a new one.")), TIME_LIMIT);
      try {
        const phoneNumber = await linkNumber({
          signal: left.signal,
          onQr: (qr) => void QRCode.toDataURL(qr, { margin: 2, width: 264 }).then((image) => send({ type: "qr", image })),
          onScanned: () => {
            clearTimeout(expired);
            send({ type: "scanned" });
          },
        });
        send({ type: "linked", phoneNumber });
      } catch (e) {
        send({ type: "error", message: errorMessage(e) });
      } finally {
        clearTimeout(expired);
        try {
          controller.close();
        } catch {
          // Already closed by the page.
        }
      }
    },
    cancel() {
      left.abort(new Error("The page was closed."));
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store, no-transform" } });
}
