import type { Server } from 'socket.io';

let io: Server | null = null;
export const setIo = (server: Server | null) => {
  io = server;
};

export const rooms = {
  user: (id: unknown) => `user:${id}`,
  project: (id: unknown) => `project:${id}`,
  task: (id: unknown) => `task:${id}`,
};

export function emit(room: string, event: string, payload: unknown) {
  io?.to(room).emit(event, payload);
}

/**
 * Removes a user from every project and task room after a membership change.
 * They are told to rejoin, and each join is permission-checked again.
 */
export function resetUserRooms(userId: string) {
  const server = io;
  if (!server) return;
  void server
    .in(rooms.user(userId))
    .fetchSockets()
    .then((sockets) => {
      for (const socket of sockets) {
        for (const room of socket.rooms) {
          if (room.startsWith('project:') || room.startsWith('task:')) socket.leave(room);
        }
        socket.emit('rooms:reset');
      }
    });
}
