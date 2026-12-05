import { Router } from 'express';
import { z } from 'zod';
import { objectId } from '@/shared';
import { projectAccess, taskAccess } from '../lib/access';
import { h, parse } from '../lib/http';
import { logger } from '../lib/logger';
import { LiveEvent, Workspace } from '../models';
import { rooms } from './events';
import { OVERLAP_MS, subscribe, toFeed, type Feed } from './hub';

/** Streams end before the function time limit; the browser reconnects and resumes. */
const STREAM_MS = 50_000;
const HEARTBEAT_MS = 15_000;
const MAX_REPLAY_MS = 5 * 60_000;

const query = z.object({
  project: objectId.optional(),
  task: objectId.optional(),
  since: z.coerce.number().int().positive().optional(),
});

export const streamRouter = Router();

streamRouter.get(
  '/stream',
  h(async (req, res) => {
    const input = parse(query, req.query);
    const userId = req.userId;
    /** room -> workspace whose membership guards it */
    const joined = new Map<string, string>();
    const join = async (room: string, check: () => Promise<{ workspace: { id?: string } }>) => {
      try {
        joined.set(room, (await check()).workspace.id!);
      } catch {
        // no access: the room is simply not joined
      }
    };
    if (input.project) await join(rooms.project(input.project), () => projectAccess(input.project!, userId));
    if (input.task) await join(rooms.task(input.task), () => taskAccess(input.task!, userId));

    const own = rooms.user(userId);
    const now = Date.now();
    const lastSeen = Number(req.get('last-event-id')) || input.since;
    const from = lastSeen ? Math.max(lastSeen - OVERLAP_MS, now - MAX_REPLAY_MS) : now;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    const write = (chunk: string) => {
      if (res.writableEnded) return;
      res.write(chunk);
      (res as { flush?: () => void }).flush?.();
    };
    write(`retry: 1000\nid: ${now}\ndata: ${JSON.stringify({ event: 'ready', payload: [...joined.keys()] })}\n\n`);

    const sent = new Set<string>();
    async function deliver(events: Feed[]) {
      const wanted = events.filter((e) => e.at >= from && !sent.has(e.id) && (e.room === own || joined.has(e.room)));
      if (!wanted.length) return;
      // Membership is re-checked at delivery time, so removed members receive nothing further.
      const needed = [...new Set(wanted.flatMap((e) => joined.get(e.room) ?? []))];
      const allowed = new Set(
        (await Workspace.find({ _id: { $in: needed }, 'members.userId': userId }, { _id: 1 }).lean()).map((w) => String(w._id)),
      );
      for (const e of wanted) {
        const guard = joined.get(e.room);
        if (sent.has(e.id) || (guard && !allowed.has(guard))) continue;
        sent.add(e.id);
        write(`id: ${e.at}\ndata: ${JSON.stringify({ id: e.id, event: e.event, payload: e.payload })}\n\n`);
      }
    }
    let queue = Promise.resolve();
    const enqueue = (load: () => Promise<Feed[]>) => {
      queue = queue.then(async () => deliver(await load())).catch((err) => logger.error({ err }, 'stream delivery failed'));
    };

    const unsubscribe = subscribe((events) => enqueue(async () => events));
    enqueue(async () =>
      (await LiveEvent.find({ room: { $in: [own, ...joined.keys()] }, createdAt: { $gte: new Date(from) } })
        .sort({ createdAt: 1, _id: 1 })
        .lean()).map(toFeed),
    );

    const heartbeat = setInterval(() => write(': ping\n\n'), HEARTBEAT_MS);
    const deadline = setTimeout(() => res.end(), STREAM_MS);
    res.on('close', () => {
      unsubscribe();
      clearInterval(heartbeat);
      clearTimeout(deadline);
    });
  }),
);
