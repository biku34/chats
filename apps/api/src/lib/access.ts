import { ROLE_RANK, type Role } from '@chats/shared';
import { Project, Task, Workspace, type ProjectDoc, type TaskDoc, type WorkspaceDoc } from '../models';
import { forbidden, notFound } from './errors';

export const roleOf = (workspace: WorkspaceDoc, userId: string): Role | null =>
  (workspace.members.find((m) => String(m.userId) === userId)?.role as Role) ?? null;

export const atLeast = (role: Role, min: Role) => ROLE_RANK[role] >= ROLE_RANK[min];

/** Non-members get 404 so that other workspaces' ids reveal nothing. */
export async function workspaceAccess(workspaceId: unknown, userId: string, min: Role = 'viewer') {
  const workspace = (await Workspace.findById(workspaceId)) as WorkspaceDoc | null;
  const role = workspace && roleOf(workspace, userId);
  if (!workspace || !role) throw notFound('Workspace');
  if (!atLeast(role, min)) throw forbidden();
  return { workspace, role };
}

export async function projectAccess(projectId: string, userId: string, min: Role = 'viewer') {
  const project = (await Project.findById(projectId)) as ProjectDoc | null;
  if (!project) throw notFound('Project');
  return { ...(await workspaceAccess(project.workspaceId, userId, min)), project };
}

export async function taskAccess(taskId: string, userId: string, min: Role = 'viewer') {
  const task = (await Task.findOne({ _id: taskId, deletedAt: null })) as TaskDoc | null;
  if (!task) throw notFound('Task');
  return { ...(await workspaceAccess(task.workspaceId, userId, min)), task };
}

/** Admins manage every task; members edit the ones they reported. */
export const canEditTask = (role: Role, task: TaskDoc, userId: string) =>
  atLeast(role, 'admin') || (role === 'member' && String(task.reporterId) === userId);

/** Members may also change the status of tasks assigned to them. */
export const canMoveTask = (role: Role, task: TaskDoc, userId: string) =>
  canEditTask(role, task, userId) || (role === 'member' && task.assignees.some((a) => String(a) === userId));
