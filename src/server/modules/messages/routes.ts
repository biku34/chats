import { Router } from 'express';
import { z } from 'zod';
import { editMessageSchema, LIMITS, objectId, sendMessageSchema } from '@/shared';
import { atLeast, taskAccess } from '../../lib/access';
import { forbidden, notFound } from '../../lib/errors';
import { h, idParam, parse } from '../../lib/http';
import { toMessages, toTask } from '../../lib/serialize';
import { Message, Task, type MessageDoc, type TaskDoc } from '../../models';
import { emit, rooms } from '../../realtime/events';
import { notify } from '../notifications/service';
import { verifyAsset } from '../uploads/cloudinary';
import { broadcast } from './service';

export const messageRouter = Router();

async function bumpCount(task: TaskDoc, by: 1 | -1) {
  const updated = await Task.findByIdAndUpdate(task._id, { $inc: { commentCount: by } }, { new: true });
  if (updated) await emit(rooms.project(task.projectId), 'task:updated', toTask(updated as unknown as TaskDoc));
}

messageRouter.get(
  '/tasks/:id/messages',
  h(async (req, res) => {
    const { task } = await taskAccess(idParam(req), req.userId);
    const { cursor } = parse(z.object({ cursor: objectId.optional() }), req.query);
    const docs = (await Message.find({ taskId: task._id, ...(cursor ? { _id: { $lt: cursor } } : {}) })
      .sort({ _id: -1 })
      .limit(LIMITS.messagePage + 1)) as unknown as MessageDoc[];
    const page = docs.slice(0, LIMITS.messagePage);
    res.json({
      messages: await toMessages([...page].reverse()),
      nextCursor: docs.length > LIMITS.messagePage ? page.at(-1)!.id : null,
    });
  }),
);

messageRouter.post(
  '/tasks/:id/messages',
  h(async (req, res) => {
    const { task, workspace } = await taskAccess(idParam(req), req.userId, 'member');
    const input = parse(sendMessageSchema, req.body);
    const memberIds = new Set(workspace.members.map((m) => String(m.userId)));
    const mentions = input.type === 'text' ? [...new Set(input.mentions)].filter((id) => memberIds.has(id)) : [];

    const message = (await Message.create({
      taskId: task._id,
      senderId: req.userId,
      type: input.type,
      mentions,
      ...(input.type === 'text' ? { text: input.text } : {}),
      ...(input.type === 'image' ? { image: await verifyAsset(input.image, workspace.id, 'image') } : {}),
      ...(input.type === 'voice' ? { voice: await verifyAsset(input.voice, workspace.id, 'audio') } : {}),
    })) as unknown as MessageDoc;

    // Watchers: reporter, assignees and anyone who has written in the thread.
    const senders = await Message.distinct('senderId', { taskId: task._id, type: { $ne: 'system' } });
    const watchers = [task.reporterId, ...task.assignees, ...senders]
      .map(String)
      .filter((id) => memberIds.has(id) && !mentions.includes(id));

    const dto = await broadcast(message, 'message:new');
    await bumpCount(task, 1);
    await notify(mentions, { type: 'mentioned', taskId: task._id, actorId: req.userId, messageId: message._id });
    await notify(watchers, { type: 'message', taskId: task._id, actorId: req.userId, messageId: message._id });
    res.status(201).json({ message: dto });
  }),
);

async function liveMessage(id: string, userId: string) {
  const message = (await Message.findOne({ _id: id, deletedAt: null })) as MessageDoc | null;
  if (!message) throw notFound('Message');
  return { ...(await taskAccess(String(message.taskId), userId, 'member')), message };
}

messageRouter.patch(
  '/messages/:id',
  h(async (req, res) => {
    const { message } = await liveMessage(idParam(req), req.userId);
    if (String(message.senderId) !== req.userId || message.type !== 'text') {
      throw forbidden('Only your own text messages can be edited');
    }
    message.text = parse(editMessageSchema, req.body).text;
    message.editedAt = new Date();
    await message.save();
    res.json({ message: await broadcast(message, 'message:update') });
  }),
);

messageRouter.delete(
  '/messages/:id',
  h(async (req, res) => {
    const { message, role, task } = await liveMessage(idParam(req), req.userId);
    if (message.type === 'system') throw forbidden('System messages cannot be deleted');
    if (String(message.senderId) !== req.userId && !atLeast(role, 'admin')) throw forbidden();
    message.deletedAt = new Date();
    await message.save();
    await broadcast(message, 'message:delete');
    await bumpCount(task, -1);
    res.status(204).end();
  }),
);
