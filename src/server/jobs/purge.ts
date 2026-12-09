import { Activity, Media, Message, Notification, Task } from '../models';
import { voiceNotesOf } from '../lib/serialize';
import { destroyAsset } from '../modules/uploads/cloudinary';

const RETENTION_MS = 30 * 86_400_000;

async function destroyMessageAssets(messages: any[]) {
  for (const m of messages) {
    if (m.image?.publicId) await destroyAsset(m.image.publicId, 'image');
    if (m.voice?.publicId) await destroyAsset(m.voice.publicId, 'audio');
  }
}

export async function purgeTasks(tasks: any[]) {
  for (const task of tasks) {
    await destroyMessageAssets(await Message.find({ taskId: task._id }));
    for (const img of task.images) await destroyAsset(img.publicId, 'image');
    for (const note of voiceNotesOf(task)) await destroyAsset(note.publicId, 'audio');
    for (const img of task.completion?.images ?? []) await destroyAsset(img.publicId, 'image');
    await Promise.all([
      Message.deleteMany({ taskId: task._id }),
      Activity.deleteMany({ taskId: task._id }),
      Notification.deleteMany({ taskId: task._id }),
    ]);
    await Task.deleteOne({ _id: task._id });
  }
}

/** Permanently removes items soft-deleted more than 30 days ago. */
export async function purgeExpired(now = Date.now()) {
  const cutoff = new Date(now - RETENTION_MS);
  await purgeTasks(await Task.find({ deletedAt: { $ne: null, $lt: cutoff } }));
  const messages = await Message.find({ deletedAt: { $ne: null, $lt: cutoff } });
  await destroyMessageAssets(messages);
  await Message.deleteMany({ _id: { $in: messages.map((m) => m._id) } });
  // Files uploaded for something that was never saved.
  await Media.deleteMany({ attached: false, createdAt: { $lt: new Date(now - 86_400_000) } });
}

