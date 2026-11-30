"use client";

import { useCallback, useEffect, useRef } from "react";
import {
  subscribeToTenantEvents,
  type RealtimeTopic,
} from "@/lib/realtime/client";

type UseLiveRefreshOptions = {
  enabled?: boolean;
  paused?: boolean;
  debounceMs?: number;
};

/**
 * Subscribes a live operational staff screen to relevant tenant SSE mutation topics.
 * Pauses automatically on hidden tabs and queues refreshes while `paused` is true.
 */
export function useLiveRefresh(
  hname: string | null | undefined,
  topics: readonly RealtimeTopic[],
  onRefresh: () => void | Promise<void>,
  options?: UseLiveRefreshOptions,
): void {
  const enabled = options?.enabled ?? true;
  const paused = options?.paused ?? false;
  const debounceMs = options?.debounceMs ?? 400;

  const onRefreshRef = useRef(onRefresh);
  const topicsRef = useRef(topics);
  const pausedRef = useRef(paused);

  const inFlightRef = useRef(false);
  const pendingAfterFlightRef = useRef(false);
  const pendingWhilePausedRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
    topicsRef.current = topics;
    pausedRef.current = paused;
  }, [onRefresh, topics, paused]);

  const runRefreshLoop = useCallback(async () => {
    if (pausedRef.current) {
      pendingWhilePausedRef.current = true;
      return;
    }
    if (inFlightRef.current) {
      pendingAfterFlightRef.current = true;
      return;
    }

    inFlightRef.current = true;
    try {
      do {
        pendingAfterFlightRef.current = false;
        if (pausedRef.current) {
          pendingWhilePausedRef.current = true;
          break;
        }
        await onRefreshRef.current();
      } while (pendingAfterFlightRef.current);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (pausedRef.current) {
      pendingWhilePausedRef.current = true;
      return;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void runRefreshLoop();
    }, debounceMs);
  }, [debounceMs, runRefreshLoop]);

  useEffect(() => {
    if (!hname || !enabled) return;

    const unsubscribe = subscribeToTenantEvents(hname, (payload) => {
      const relevant =
        Boolean(payload.overflow) ||
        payload.topics.some((topic) => topicsRef.current.includes(topic));
      if (!relevant) return;
      scheduleRefresh();
    });

    return () => {
      unsubscribe();
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [hname, enabled, scheduleRefresh]);

  useEffect(() => {
    if (!enabled || paused || !pendingWhilePausedRef.current) return;
    pendingWhilePausedRef.current = false;
    scheduleRefresh();
  }, [enabled, paused, scheduleRefresh]);
}
