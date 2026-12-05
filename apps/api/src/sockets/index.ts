import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { objectId } from '@chats/shared';
import { clientOrigins } from '../config/env';
import { projectAccess, taskAccess } from '../lib/access';
import { User } from '../models';
import { verifySocketToken } from '../modules/auth/tokens';
import { rooms, setIo } from './realtime';

export function attachSockets(http: HttpServer) {
  const io = new Server(http, { cors: { origin: clientOrigins, credentials: true } });
  setIo(io);

  io.use((socket, next) => {
    try {
      socket.data.userId = verifySocketToken(String(socket.handshake.auth?.token ?? ''));
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const userId: string = socket.data.userId;
    void socket.join(rooms.user(userId));

    const guardedJoin = (
      scope: 'task' | 'project',
      check: (id: string) => Promise<unknown>,
    ) => {
      const field = `${scope}Id`;
      socket.on(`${scope}:join`, async (payload, ack) => {
        let ok = false;
        try {
          const id = objectId.parse(payload?.[field]);
          await check(id);
          await socket.join(rooms[scope](id));
          ok = true;
        } catch {
          // unauthorised or malformed: stay out of the room
        }
        if (typeof ack === 'function') ack({ ok });
      });
      socket.on(`${scope}:leave`, (payload) => {
        if (typeof payload?.[field] === 'string') void socket.leave(rooms[scope](payload[field]));
      });
    };

    guardedJoin('task', (id) => taskAccess(id, userId));
    guardedJoin('project', (id) => projectAccess(id, userId));

    socket.on('typing', async (payload) => {
      const room = rooms.task(payload?.taskId);
      if (!socket.rooms.has(room)) return;
      const user = await User.findById(userId, { name: 1 }).lean();
      socket.to(room).emit('typing', { taskId: payload.taskId, userId, name: user?.name });
    });
  });

  return io;
}
