import { Router } from 'express';
import { createProjectSchema, DEFAULT_STATUSES, PRIORITIES, updateProjectSchema, type StatsDto } from '@chats/shared';
import { projectAccess, workspaceAccess } from '../../lib/access';
import { conflict } from '../../lib/errors';
import { h, idParam, parse } from '../../lib/http';
import { toProject, toTask, userNames } from '../../lib/serialize';
import { Activity, Project, Task, type ProjectDoc, type TaskDoc } from '../../models';

export const projectRouter = Router();

projectRouter.get(
  '/workspaces/:id/projects',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId);
    const projects = (await Project.find({ workspaceId: workspace._id }).sort({ createdAt: 1 })) as ProjectDoc[];
    res.json({ projects: projects.map(toProject) });
  }),
);

projectRouter.post(
  '/workspaces/:id/projects',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId, 'admin');
    const { name, key } = parse(createProjectSchema, req.body);
    if (await Project.exists({ workspaceId: workspace._id, key })) throw conflict(`Key ${key} is already used`);
    const project = (await Project.create({
      workspaceId: workspace._id,
      name,
      key,
      statuses: DEFAULT_STATUSES,
    })) as unknown as ProjectDoc;
    res.status(201).json({ project: toProject(project) });
  }),
);

projectRouter.get(
  '/projects/:id',
  h(async (req, res) => {
    const { project, role } = await projectAccess(idParam(req), req.userId);
    res.json({ project: toProject(project), role });
  }),
);

projectRouter.patch(
  '/projects/:id',
  h(async (req, res) => {
    const { project } = await projectAccess(idParam(req), req.userId, 'admin');
    // Renaming the key only affects tasks created afterwards.
    project.set(parse(updateProjectSchema, req.body));
    await project.save();
    res.json({ project: toProject(project) });
  }),
);

projectRouter.get(
  '/projects/:id/stats',
  h(async (req, res) => {
    const { project } = await projectAccess(idParam(req), req.userId);
    const live = { projectId: project._id, deletedAt: null, archived: false };
    const [rows, overdue, activity] = await Promise.all([
      Task.aggregate<{ _id: { status: string; priority: string }; n: number }>([
        { $match: live },
        { $group: { _id: { status: '$status', priority: '$priority' }, n: { $sum: 1 } } },
      ]),
      Task.find({ ...live, status: { $ne: 'done' }, dueDate: { $lt: new Date() } }).sort({ dueDate: 1 }).limit(20),
      Activity.find({ projectId: project._id }).sort({ _id: -1 }).limit(20),
    ]);
    const byStatus: Record<string, number> = Object.fromEntries(project.statuses.map((s) => [s.id!, 0]));
    const byPriority = Object.fromEntries(PRIORITIES.map((p) => [p, 0])) as StatsDto['byPriority'];
    let total = 0;
    for (const row of rows) {
      total += row.n;
      byStatus[row._id.status] = (byStatus[row._id.status] ?? 0) + row.n;
      byPriority[row._id.priority as keyof typeof byPriority] += row.n;
    }
    const names = await userNames(activity.map((a) => a.actorId));
    const keys = new Map(
      (await Task.find({ _id: { $in: activity.map((a) => a.taskId) } }, { key: 1 }).lean()).map((t) => [String(t._id), t.key]),
    );
    const stats: StatsDto = {
      total,
      byStatus,
      byPriority,
      overdue: (overdue as unknown as TaskDoc[]).map(toTask),
      recent: activity.map((a) => ({
        id: a.id,
        taskId: String(a.taskId),
        taskKey: keys.get(String(a.taskId)) ?? '',
        actorName: names.get(String(a.actorId)) ?? 'Former user',
        action: a.action,
        from: a.from ?? null,
        to: a.to ?? null,
        createdAt: (a as any).createdAt.toISOString(),
      })),
    };
    res.json({ stats });
  }),
);
