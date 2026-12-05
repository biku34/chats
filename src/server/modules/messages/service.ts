import { toMessages } from '../../lib/serialize';
import { Activity, Message, type MessageDoc, type TaskDoc } from '../../models';
import { emit, rooms } from '../../realtime/events';

export async function broadcast(doc: MessageDoc, event: 'message:new' | 'message:update' | 'message:delete') {
  const [dto] = await toMessages([doc]);
  await emit(rooms.task(doc.taskId), event, dto);
  return dto!;
}

/** Writes an activity entry and, when `systemText` is given, a system message in the thread. */
export async function record(
  task: TaskDoc,
  actorId: string,
  entry: { action: string; from?: string | null; to?: string | null },
  systemText?: string,
) {
  await Activity.create({ ...entry, actorId, taskId: task._id, projectId: task.projectId });
  if (!systemText) return;
  const message = await Message.create({ taskId: task._id, senderId: actorId, type: 'system', text: systemText });
  await broadcast(message as unknown as MessageDoc, 'message:new');
}
