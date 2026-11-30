"use client";

import { tenantApiUrl } from "@/lib/api/client";
import type { RealtimeTopic } from "@/lib/realtime/event-bus";

export type { RealtimeTopic };

export type RealtimeChangePayload = {
  seq: number;
  topics: RealtimeTopic[];
  overflow?: boolean;
  missed?: boolean;
  ts: number;
};

type Listener = (payload: RealtimeChangePayload) => void;

type TenantStreamState = {
  hname: string;
  key: string;
  subscribers: Set<Listener>;
  eventSource: EventSource | null;
  lastSeq: number | null;
  hideTimer: number | null;
  reconnectTimer: number | null;
  reconnectDelayMs: number;
  onVisibilityOrFocus: () => void;
};

const HIDE_GRACE_MS = 5_000;
const INITIAL_RECONNECT_MS = 2_000;
const MAX_RECONNECT_MS = 30_000;

const tenantStreams = new Map<string, TenantStreamState>();

function closeEventSource(state: TenantStreamState) {
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
}

function clearTimers(state: TenantStreamState) {
  if (state.hideTimer !== null) {
    window.clearTimeout(state.hideTimer);
    state.hideTimer = null;
  }
  if (state.reconnectTimer !== null) {
    window.clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
}

function connectStream(state: TenantStreamState) {
  if (
    typeof window === "undefined" ||
    typeof EventSource === "undefined" ||
    state.subscribers.size === 0 ||
    document.hidden ||
    state.eventSource
  ) {
    return;
  }

  if (state.reconnectTimer !== null) {
    window.clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }

  const base = tenantApiUrl(state.hname, "/events");
  const url =
    state.lastSeq !== null ? `${base}?since=${state.lastSeq}` : base;

  const es = new EventSource(url);
  state.eventSource = es;

  es.addEventListener("ready", (event: MessageEvent<string>) => {
    state.reconnectDelayMs = INITIAL_RECONNECT_MS;
    try {
      const parsed = JSON.parse(event.data) as { seq?: number };
      if (
        typeof parsed.seq === "number" &&
        (state.lastSeq === null || parsed.seq > state.lastSeq)
      ) {
        state.lastSeq = parsed.seq;
      }
    } catch {
      // Ignore malformed ready frame
    }
  });

  es.addEventListener("change", (event: MessageEvent<string>) => {
    state.reconnectDelayMs = INITIAL_RECONNECT_MS;
    try {
      const parsed = JSON.parse(event.data) as RealtimeChangePayload;
      if (
        typeof parsed.seq === "number" &&
        (state.lastSeq === null || parsed.seq > state.lastSeq)
      ) {
        state.lastSeq = parsed.seq;
      }
      for (const listener of state.subscribers) {
        try {
          listener(parsed);
        } catch {
          // Isolate listener errors
        }
      }
    } catch {
      // Ignore malformed change frame
    }
  });

  es.onerror = () => {
    closeEventSource(state);
    if (state.subscribers.size === 0 || document.hidden) {
      return;
    }
    if (state.reconnectTimer !== null) {
      return;
    }
    const delay = state.reconnectDelayMs;
    state.reconnectDelayMs = Math.min(delay * 2, MAX_RECONNECT_MS);
    state.reconnectTimer = window.setTimeout(() => {
      state.reconnectTimer = null;
      connectStream(state);
    }, delay);
  };
}

/**
 * Subscribes to the shared per-tenant staff SSE stream with hidden-tab pause and delta sync.
 */
export function subscribeToTenantEvents(
  hname: string,
  listener: Listener,
): () => void {
  if (typeof window === "undefined" || !hname.trim()) {
    return () => {};
  }

  const cleanHname = hname.trim();
  const key = cleanHname.toLowerCase();
  let state = tenantStreams.get(key);

  if (!state) {
    const newState: TenantStreamState = {
      hname: cleanHname,
      key,
      subscribers: new Set(),
      eventSource: null,
      lastSeq: null,
      hideTimer: null,
      reconnectTimer: null,
      reconnectDelayMs: INITIAL_RECONNECT_MS,
      onVisibilityOrFocus: () => {
        if (document.hidden) {
          if (newState.reconnectTimer !== null) {
            window.clearTimeout(newState.reconnectTimer);
            newState.reconnectTimer = null;
          }
          if (newState.hideTimer === null && newState.eventSource) {
            newState.hideTimer = window.setTimeout(() => {
              newState.hideTimer = null;
              if (document.hidden) {
                closeEventSource(newState);
              }
            }, HIDE_GRACE_MS);
          }
          return;
        }

        if (newState.hideTimer !== null) {
          window.clearTimeout(newState.hideTimer);
          newState.hideTimer = null;
        }
        connectStream(newState);
      },
    };

    document.addEventListener("visibilitychange", newState.onVisibilityOrFocus);
    window.addEventListener("focus", newState.onVisibilityOrFocus);
    tenantStreams.set(key, newState);
    state = newState;
  }

  state.subscribers.add(listener);
  connectStream(state);

  const activeState = state;
  return () => {
    activeState.subscribers.delete(listener);
    if (activeState.subscribers.size === 0) {
      clearTimers(activeState);
      closeEventSource(activeState);
      document.removeEventListener(
        "visibilitychange",
        activeState.onVisibilityOrFocus,
      );
      window.removeEventListener("focus", activeState.onVisibilityOrFocus);
      tenantStreams.delete(activeState.key);
    }
  };
}
