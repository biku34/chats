import { Types } from 'mongoose';
import { logger } from '../lib/logger';
import { redis } from '../lib/redis';
import { LiveEvent } from '../models';
import { CHANNEL, type Feed } from './hub';

export const rooms = {
  user: (id: unknown) => `user:${id}`,
  project: (id: unknown) => `project:${id}`,
  task: (id: unknown) => `task:${id}`,
};

/**
 * Publishes an event to every server instance. Redis delivers it at once; the database copy lets a
 * browser that briefly lost its connection catch up on what it missed.
 */
export async function emit(room: string, event: string, payload: unknown) {
  const _id = new Types.ObjectId();
  const createdAt = new Date();
  const feed: Feed = { id: String(_id), room, event, payload, at: createdAt.getTime() };
  await Promise.all([
    LiveEvent.create({ _id, room, event, payload, createdAt }),
    redis?.publish(CHANNEL, feed).catch((err) => logger.warn({ err }, 'live publish failed')),
  ]);
}

/** Tells a user's open pages that their access changed, so they re-read what they may see. */
export const accessChanged = (userId: unknown) => emit(rooms.user(userId), 'access:changed', {});
