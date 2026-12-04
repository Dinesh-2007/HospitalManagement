import { getSafeDbName } from "@/lib/db/pool";

export type RealtimeTopic =
  | "appointments"
  | "consultation_fees"
  | "vitals"
  | "consultations"
  | "pharmacy"
  | "billing"
  | "infrastructure"
  | "housekeeping"
  | "care_plans"
  | "resources";

export type TenantRealtimeEvent = {
  seq: number;
  topics: RealtimeTopic[];
  ts: number;
};

type TenantBusState = {
  seq: number;
  history: TenantRealtimeEvent[];
  subscribers: Set<(ev: TenantRealtimeEvent) => void>;
};

const MAX_HISTORY = 100;

declare global {
  var __hsmsRealtimeBus: Map<string, TenantBusState> | undefined;
}

const realtimeBus =
  globalThis.__hsmsRealtimeBus ?? new Map<string, TenantBusState>();
globalThis.__hsmsRealtimeBus = realtimeBus;

function getOrCreateTenantState(hname: string): TenantBusState {
  const key = getSafeDbName(hname);
  let state = realtimeBus.get(key);
  if (!state) {
    state = {
      seq: 0,
      history: [],
      subscribers: new Set(),
    };
    realtimeBus.set(key, state);
  }
  return state;
}

/**
 * Publishes an in-memory change notification to active staff SSE subscribers for a tenant.
 */
export function publishTenantEvent(
  hname: string,
  topics: RealtimeTopic | readonly RealtimeTopic[],
): TenantRealtimeEvent | null {
  const cleanHname = hname.trim();
  if (!cleanHname) return null;

  const topicList = Array.from(
    new Set(Array.isArray(topics) ? topics : [topics]),
  ) as RealtimeTopic[];
  if (topicList.length === 0) return null;

  const state = getOrCreateTenantState(cleanHname);
  state.seq += 1;
  const event: TenantRealtimeEvent = {
    seq: state.seq,
    topics: topicList,
    ts: Date.now(),
  };

  state.history.push(event);
  if (state.history.length > MAX_HISTORY) {
    state.history.shift();
  }

  for (const subscriber of state.subscribers) {
    try {
      subscriber(event);
    } catch {
      // Never let one closed subscriber disrupt others or caller mutations
    }
  }

  return event;
}

/**
 * Subscribes a listener to live tenant mutation events and returns an unsubscribe callback.
 */
export function subscribeTenantEvents(
  hname: string,
  listener: (ev: TenantRealtimeEvent) => void,
): () => void {
  const state = getOrCreateTenantState(hname.trim());
  state.subscribers.add(listener);
  return () => {
    state.subscribers.delete(listener);
  };
}

/**
 * Computes missed topics from the in-memory ring buffer since a client's last sequence number.
 */
export function getTenantEventDelta(
  hname: string,
  sinceSeq: number,
): { latestSeq: number; topics: RealtimeTopic[]; overflow: boolean } {
  const state = realtimeBus.get(getSafeDbName(hname.trim()));
  if (!state) {
    return { latestSeq: 0, topics: [], overflow: false };
  }

  const latestSeq = state.seq;
  if (sinceSeq >= latestSeq) {
    return { latestSeq, topics: [], overflow: false };
  }

  if (state.history.length === 0 || sinceSeq < state.history[0].seq - 1) {
    return { latestSeq, topics: [], overflow: true };
  }

  const missedTopics = new Set<RealtimeTopic>();
  for (const ev of state.history) {
    if (ev.seq > sinceSeq) {
      for (const topic of ev.topics) {
        missedTopics.add(topic);
      }
    }
  }

  return {
    latestSeq,
    topics: Array.from(missedTopics),
    overflow: false,
  };
}

export function getTenantLatestSeq(hname: string): number {
  const state = realtimeBus.get(getSafeDbName(hname.trim()));
  return state?.seq ?? 0;
}
