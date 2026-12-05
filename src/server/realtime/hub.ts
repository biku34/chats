import { logger } from '../lib/logger';
import { LiveEvent } from '../models';

export interface Feed {
  id: string;
  room: string;
  event: string;
  payload: unknown;
  at: number;
}

const POLL_MS = 400;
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
    if (fresh.length) listeners.forEach((l) => l(fresh));
  } catch (err) {
    logger.error({ err }, 'event poll failed');
  }
  timer = listeners.size ? setTimeout(poll, POLL_MS) : null;
}

/** One poller per instance, however many streams it is serving. */
export function subscribe(listener: Listener) {
  listeners.add(listener);
  if (!timer) {
    since = Date.now();
    timer = setTimeout(poll, POLL_MS);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearTimeout(timer);
      timer = null;
      seen.clear();
    }
  };
}
