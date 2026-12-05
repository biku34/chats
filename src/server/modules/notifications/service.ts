import type { NotificationDto } from '@/shared';
import { userNames } from '../../lib/serialize';
import { Notification, Task } from '../../models';
import { emit, rooms } from '../../realtime/events';

export async function toNotifications(docs: any[]): Promise<NotificationDto[]> {
  const names = await userNames(docs.map((d) => d.actorId));
  const tasks = await Task.find({ _id: { $in: docs.map((d) => d.taskId) } }, { key: 1, title: 1 }).lean();
  const byId = new Map(tasks.map((t) => [String(t._id), t]));
  return docs.map((n) => ({
    id: n.id,
    type: n.type,
    taskId: String(n.taskId),
    taskKey: byId.get(String(n.taskId))?.key ?? '',
    taskTitle: byId.get(String(n.taskId))?.title ?? 'Deleted task',
    actorName: names.get(String(n.actorId)) ?? 'Former user',
    readAt: n.readAt?.toISOString() ?? null,
    createdAt: n.createdAt.toISOString(),
  }));
}

export async function notify(
  userIds: unknown[],
  data: { type: NotificationDto['type']; taskId: unknown; actorId: string; messageId?: unknown },
) {
  const recipients = [...new Set(userIds.map(String))].filter((id) => id !== data.actorId);
  if (!recipients.length) return;
  const docs = await Notification.insertMany(recipients.map((userId) => ({ ...data, userId })) as any[]);
  const dtos = await toNotifications(docs);
  await Promise.all(dtos.map((dto, i) => emit(rooms.user(recipients[i]), 'notification:new', dto)));
}
