import { LiveEvent } from '../models';

export const rooms = {
  user: (id: unknown) => `user:${id}`,
  project: (id: unknown) => `project:${id}`,
  task: (id: unknown) => `task:${id}`,
};

/** Publishes through the database so that every server instance can deliver it. */
export async function emit(room: string, event: string, payload: unknown) {
  await LiveEvent.create({ room, event, payload });
}

/** Tells a user's open pages that their access changed, so they re-read what they may see. */
export const accessChanged = (userId: unknown) => emit(rooms.user(userId), 'access:changed', {});
