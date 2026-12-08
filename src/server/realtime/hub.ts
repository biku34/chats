import { logger } from '../lib/logger';
import { redis } from '../lib/redis';
import { LiveEvent } from '../models';

export interface Feed {
  id: string;
  room: string;
  event: string;
  payload: unknown;
  at: number;
}

export const CHANNEL = 'sam:live';
/** Without Redis, the database is polled for new events. */
const POLL_MS = 1000;
/** Re-read a short window each time, since instances can commit slightly out of order. */
export const OVERLAP_MS = 3000;

export const toFeed = (d: any): Feed => ({
  id: String(d._id),
  room: d.room,
  event: d.event,
  payload: d.payload,
  at: d.createdAt.getTime(),
});

type Listener = (events: Feed[]) => void;
const listeners = new Set<Listener>();
const publish = (events: Feed[]) => events.length && listeners.forEach((l) => l(events));

// Redis: one subscription per instance, however many streams it is serving.
let subscription: ReturnType<NonNullable<typeof redis>['subscribe']> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;

function listen() {
  if (!redis || subscription || !listeners.size) return;
  const sub = redis.subscribe<Feed>(CHANNEL);
  subscription = sub;
  sub.on('message', ({ message }) => publish([message]));
  sub.on('error', (err) => {
    logger.warn({ err }, 'live subscription dropped');
    if (subscription === sub) subscription = null;
    void sub.unsubscribe().catch(() => {});
    retry ??= setTimeout(() => { retry = null; listen(); }, 1000);
  });
}

// Database polling, the fallback.
const seen = new Map<string, number>();
let since = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

async function poll() {
  try {
    const from = since - OVERLAP_MS;
    const startedAt = Date.now();
    const docs = await LiveEvent.find({ createdAt: { $gte: new Date(from) } }).sort({ createdAt: 1, _id: 1 }).lean();
    since = startedAt;
    const fresh = docs.map(toFeed).filter((e) => !seen.has(e.id));
    fresh.forEach((e) => seen.set(e.id, e.at));
    for (const [id, at] of seen) if (at < from - OVERLAP_MS) seen.delete(id);
    publish(fresh);
  } catch (err) {
    logger.error({ err }, 'event poll failed');
  }
  timer = listeners.size ? setTimeout(poll, POLL_MS) : null;
}

export function subscribe(listener: Listener) {
  listeners.add(listener);
  if (redis) listen();
  else if (!timer) {
    since = Date.now();
    timer = setTimeout(poll, POLL_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    if (subscription) void subscription.unsubscribe().catch(() => {});
    subscription = null;
    if (retry) clearTimeout(retry);
    retry = null;
    if (timer) clearTimeout(timer);
    timer = null;
    seen.clear();
  };
}
