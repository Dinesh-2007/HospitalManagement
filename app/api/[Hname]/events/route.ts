import { requireStaffAuth } from "@/lib/auth/session";
import {
  getTenantEventDelta,
  getTenantLatestSeq,
  subscribeTenantEvents,
} from "@/lib/realtime/event-bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ Hname: string }> },
) {
  const { Hname } = await params;
  const hname = decodeURIComponent(Hname);

  const auth = await requireStaffAuth(hname);
  if ("response" in auth) return auth.response;

  const { searchParams } = new URL(request.url);
  const sinceRaw = searchParams.get("since");
  const parsedSince =
    sinceRaw !== null && sinceRaw.trim() !== "" ? Number(sinceRaw) : null;
  const sinceSeq =
    parsedSince !== null && Number.isInteger(parsedSince) && parsedSince >= 0
      ? parsedSince
      : null;

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let unsubscribe = () => {};
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

      const closeAll = () => {
        if (closed) return;
        closed = true;
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        unsubscribe();
        request.signal.removeEventListener("abort", closeAll);
        try {
          controller.close();
        } catch {
          // Stream may already be closed
        }
      };

      cleanup = closeAll;

      const sendEvent = (eventName: string, payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`,
            ),
          );
        } catch {
          closeAll();
        }
      };

      unsubscribe = subscribeTenantEvents(hname, (ev) => {
        sendEvent("change", ev);
      });

      sendEvent("ready", {
        seq: getTenantLatestSeq(hname),
        ts: Date.now(),
      });

      if (sinceSeq !== null) {
        const delta = getTenantEventDelta(hname, sinceSeq);
        if (delta.overflow || delta.topics.length > 0) {
          sendEvent("change", {
            seq: delta.latestSeq,
            topics: delta.topics,
            overflow: delta.overflow,
            missed: true,
            ts: Date.now(),
          });
        }
      }

      heartbeatTimer = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          closeAll();
        }
      }, HEARTBEAT_MS);

      if (request.signal.aborted) {
        closeAll();
      } else {
        request.signal.addEventListener("abort", closeAll);
      }
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
