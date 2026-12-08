import { Router } from 'express';
import { readNotificationsSchema } from '@/shared';
import { h, parse } from '../../lib/http';
import { Notification, Task, Workspace } from '../../models';
import { toNotifications } from './service';

export const notificationRouter = Router();

notificationRouter.get(
  '/notifications',
  h(async (req, res) => {
    // Hide anything from workspaces the user no longer belongs to.
    const [workspaces, docs] = await Promise.all([
      Workspace.find({ 'members.userId': req.userId }, { _id: 1 }).lean(),
      Notification.find({ userId: req.userId }).sort({ _id: -1 }).limit(100),
    ]);
    const tasks = await Task.find(
      { _id: { $in: docs.map((d) => d.taskId) }, workspaceId: { $in: workspaces.map((w) => w._id) }, deletedAt: null },
      { _id: 1 },
    ).lean();
    const visible = new Set(tasks.map((t) => String(t._id)));
    const shown = docs.filter((d) => visible.has(String(d.taskId)));
    res.json({ notifications: await toNotifications(shown), unread: shown.filter((d) => !d.readAt).length });
  }),
);

notificationRouter.patch(
  '/notifications/read',
  h(async (req, res) => {
    const { ids } = parse(readNotificationsSchema, req.body);
    await Notification.updateMany(
      { userId: req.userId, readAt: null, ...(ids ? { _id: { $in: ids } } : {}) },
      { readAt: new Date() },
    );
    res.status(204).end();
  }),
);
