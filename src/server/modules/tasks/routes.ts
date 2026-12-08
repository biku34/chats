import { Router } from 'express';
import { createTaskSchema, moveTaskSchema, taskQuerySchema, updateTaskSchema, type ActivityDto } from '@/shared';
import { canEditTask, canMoveTask, projectAccess, taskAccess } from '../../lib/access';
import { forbidden, notFound } from '../../lib/errors';
import { h, idParam, parse } from '../../lib/http';
import { toProject, toTask, userNames } from '../../lib/serialize';
import { Activity, Project, Task, type ProjectDoc, type TaskDoc } from '../../models';
import { emit, rooms } from '../../realtime/events';
import { record } from '../messages/service';
import { createTask, moveTask, updateTask } from './service';

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const SORTS = {
  order: { order: 1, _id: 1 },
  updated: { updatedAt: -1 },
  created: { createdAt: -1 },
  due: { dueDate: 1, _id: 1 },
} as const;

async function projectOf(task: TaskDoc) {
  const project = (await Project.findById(task.projectId)) as ProjectDoc | null;
  if (!project) throw notFound('Project');
  return project;
}

export const taskRouter = Router();

taskRouter.post(
  '/projects/:id/tasks',
  h(async (req, res) => {
    const { project, workspace } = await projectAccess(idParam(req), req.userId, 'admin');
    const task = await createTask(project, workspace, req.userId, parse(createTaskSchema, req.body));
    res.status(201).json({ task: toTask(task) });
  }),
);

taskRouter.get(
  '/projects/:id/tasks',
  h(async (req, res) => {
    const { project } = await projectAccess(idParam(req), req.userId);
    const query = parse(taskQuerySchema, req.query);
    const filter: Record<string, unknown> = { projectId: project._id, deletedAt: null, archived: false };
    if (query.status) filter.status = query.status;
    if (query.state) filter.status = query.state === 'done' ? 'done' : { $ne: 'done' };
    if (query.priority) filter.priority = query.priority;
    if (query.assignee) filter.assignees = query.assignee;
    if (query.reporter) filter.reporterId = query.reporter;
    if (query.label) filter.labels = query.label;
    if (query.due === 'none') filter.dueDate = null;
    if (query.due === 'overdue') {
      filter.dueDate = { $lt: new Date() };
      if (!query.status) filter.status = { $ne: 'done' };
    }
    if (query.due === 'week') filter.dueDate = { $gte: new Date(), $lt: new Date(Date.now() + 7 * 86_400_000) };
    if (query.q?.trim()) {
      const match = new RegExp(escapeRegex(query.q.trim()), 'i');
      filter.$or = [{ title: match }, { description: match }, { key: match }];
    }
    const docs = (await Task.find(filter)
      .sort(SORTS[query.sort])
      .skip(query.cursor)
      .limit(query.limit + 1)) as unknown as TaskDoc[];
    res.json({
      tasks: docs.slice(0, query.limit).map(toTask),
      nextCursor: docs.length > query.limit ? query.cursor + query.limit : null,
    });
  }),
);

taskRouter.get(
  '/tasks/:id',
  h(async (req, res) => {
    const { task, role } = await taskAccess(idParam(req), req.userId);
    res.json({
      task: toTask(task),
      project: toProject(await projectOf(task)),
      role,
      permissions: {
        edit: canEditTask(role, task, req.userId),
        move: canMoveTask(role, task, req.userId),
        comment: role !== 'viewer',
      },
    });
  }),
);

taskRouter.patch(
  '/tasks/:id',
  h(async (req, res) => {
    const { task, role, workspace } = await taskAccess(idParam(req), req.userId, 'member');
    const input = parse(updateTaskSchema, req.body);
    const statusOnly = Object.keys(input).every((k) => k === 'status');
    const allowed = statusOnly ? canMoveTask(role, task, req.userId) : canEditTask(role, task, req.userId);
    if (!allowed) throw forbidden();
    const updated = await updateTask(await projectOf(task), workspace, task, req.userId, input);
    res.json({ task: toTask(updated) });
  }),
);

taskRouter.patch(
  '/tasks/:id/move',
  h(async (req, res) => {
    const { task, role } = await taskAccess(idParam(req), req.userId, 'member');
    if (!canMoveTask(role, task, req.userId)) throw forbidden('You can only move tasks you created or are assigned to');
    const { status, beforeId, proof } = parse(moveTaskSchema, req.body);
    // Done is the assignee's word that the work is finished; the person who handed it out can only reopen it.
    if (status === 'done' && task.status !== 'done' && !task.assignees.some((a) => String(a) === req.userId)) {
      throw forbidden('Only the person this task is assigned to can mark it done');
    }
    const moved = await moveTask(await projectOf(task), task, req.userId, status, beforeId ?? null, proof);
    res.json({ task: toTask(moved) });
  }),
);

taskRouter.delete(
  '/tasks/:id',
  h(async (req, res) => {
    const { task, role } = await taskAccess(idParam(req), req.userId, 'member');
    if (!canEditTask(role, task, req.userId)) throw forbidden();
    task.deletedAt = new Date();
    await task.save();
    await record(task, req.userId, { action: 'deleted' });
    await emit(rooms.project(task.projectId), 'task:deleted', { id: task.id });
    await emit(rooms.task(task.id), 'task:deleted', { id: task.id });
    res.status(204).end();
  }),
);

taskRouter.get(
  '/tasks/:id/activity',
  h(async (req, res) => {
    const { task } = await taskAccess(idParam(req), req.userId);
    const docs = await Activity.find({ taskId: task._id }).sort({ _id: -1 }).limit(200);
    const names = await userNames(docs.map((d) => d.actorId));
    const activity: ActivityDto[] = docs.map((a) => ({
      id: a.id,
      actorName: names.get(String(a.actorId)) ?? 'Former user',
      action: a.action,
      from: a.from ?? null,
      to: a.to ?? null,
      createdAt: (a as any).createdAt.toISOString(),
    }));
    res.json({ activity });
  }),
);
