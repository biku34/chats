import bcrypt from 'bcryptjs';
import { Router } from 'express';
import {
  addMemberSchema, companyDomain, createTeammateSchema, createWorkspaceSchema, inviteSchema, updateMemberSchema,
  DONE_PAGE, type DashboardDto, type DirectoryDto, type MemberDto, type Role,
} from '@/shared';
import { appUrl, isTest } from '../../config/env';
import { purgeTasks } from '../../jobs/purge';
import { atLeast, roleOf, workspaceAccess } from '../../lib/access';
import { bumpVersion, cached } from '../../lib/cache';
import { domainOf, onDomain } from '../../lib/domain';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { toProject, toTask } from '../../lib/serialize';
import { h, idParam, parse } from '../../lib/http';
import { Audit, Invite, Media, Project, Task, User, Workspace, type WorkspaceDoc } from '../../models';
import { accessChanged } from '../../realtime/events';
import { randomToken, sha256 } from '../auth/tokens';

const INVITE_DAYS = 7;

const toWorkspace = (w: WorkspaceDoc, userId: string) => ({
  id: w.id,
  name: w.name,
  slug: w.slug,
  role: roleOf(w, userId)!,
});

const slugify = (name: string) => {
  const stem = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
  return `${stem}-${sha256(randomToken()).slice(0, 8)}`;
};

export const workspaceRouter = Router();

workspaceRouter.get(
  '/workspaces',
  h(async (req, res) => {
    const list = (await Workspace.find({ 'members.userId': req.userId }).sort({ createdAt: 1 })) as WorkspaceDoc[];
    res.json({ workspaces: list.map((w) => toWorkspace(w, req.userId)) });
  }),
);

workspaceRouter.post(
  '/workspaces',
  h(async (req, res) => {
    const { name } = parse(createWorkspaceSchema, req.body);
    const workspace = (await Workspace.create({
      name,
      slug: slugify(name),
      ownerId: req.userId,
      members: [{ userId: req.userId, role: 'owner' }],
    })) as unknown as WorkspaceDoc;
    res.status(201).json({ workspace: toWorkspace(workspace, req.userId) });
  }),
);

workspaceRouter.delete(
  '/workspaces/:id',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId, 'owner');
    await purgeTasks(await Task.find({ workspaceId: workspace._id }));
    await Project.deleteMany({ workspaceId: workspace._id });
    await Invite.deleteMany({ workspaceId: workspace._id });
    await Media.deleteMany({ workspaceId: workspace._id });
    await workspace.deleteOne();
    await Promise.all(workspace.members.map((m) => accessChanged(m.userId)));
    res.status(204).end();
  }),
);

const CACHE_SECONDS = 120;

/** Cached until someone joins, leaves or changes role (those writes bump the workspace). */
const membersOf = (workspace: WorkspaceDoc): Promise<MemberDto[]> =>
  cached(`workspace:${workspace.id}`, 'members', CACHE_SECONDS, () => readMembers(workspace));

async function readMembers(workspace: WorkspaceDoc): Promise<MemberDto[]> {
  const users = await User.find({ _id: { $in: workspace.members.map((m) => m.userId) } }, { name: 1, email: 1 }).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return workspace.members.flatMap((m) => {
    const u = byId.get(String(m.userId));
    return u ? [{ userId: String(m.userId), name: u.name, email: u.email, role: m.role as Role }] : [];
  });
}

workspaceRouter.get(
  '/workspaces/:id/members',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId);
    res.json({ members: await membersOf(workspace) });
  }),
);

/**
 * Everything the dashboard shows, in one round trip: the task list, its people, all open work and
 * the latest finished work. Members only receive the tasks assigned to them.
 */
workspaceRouter.get(
  '/workspaces/:id/dashboard',
  h(async (req, res) => {
    const { workspace, role } = await workspaceAccess(idParam(req), req.userId);
    const project = await Project.findOne({ workspaceId: workspace._id, archived: false }).sort({ createdAt: 1 });
    if (!project) {
      res.json({ project: null, role, members: await membersOf(workspace), open: [], done: [], doneTotal: 0 } satisfies DashboardDto);
      return;
    }
    const base = { projectId: project._id, deletedAt: null, archived: false, ...(role === 'member' ? { assignees: req.userId } : {}) };
    // Members only see their own tasks, so each of them has a copy of their own; everyone else shares one.
    const lists = cached(`project:${project.id}`, `dashboard:${role === 'member' ? req.userId : 'all'}`, CACHE_SECONDS, async () => {
      const [open, done, doneTotal] = await Promise.all([
        Task.find({ ...base, status: { $ne: 'done' } }).sort({ updatedAt: -1 }).limit(500),
        Task.find({ ...base, status: 'done' }).sort({ updatedAt: -1 }).limit(DONE_PAGE),
        Task.countDocuments({ ...base, status: 'done' }),
      ]);
      return { open: open.map((t) => toTask(t as never)), done: done.map((t) => toTask(t as never)), doneTotal };
    });
    const [members, tasks] = await Promise.all([membersOf(workspace), lists]);
    res.json({ project: toProject(project as never), role, members, ...tasks } satisfies DashboardDto);
  }),
);

/** Colleagues on the admin's own company domain. */
workspaceRouter.get(
  '/workspaces/:id/directory',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId, 'admin');
    const domain = await domainOf(req.userId);
    const users = domain
      ? await User.find({ email: onDomain(domain) }, { name: 1, email: 1 }).sort({ name: 1 }).collation({ locale: 'en' }).limit(500).lean()
      : [];
    const directory: DirectoryDto = {
      domain,
      people: users.map((u) => ({
        userId: String(u._id),
        name: u.name,
        email: u.email,
        member: Boolean(roleOf(workspace, String(u._id))),
      })),
    };
    res.json(directory);
  }),
);

async function join(workspace: WorkspaceDoc, userId: string, role: Role, actorId: string) {
  await Workspace.updateOne(
    { _id: workspace._id, 'members.userId': { $ne: userId } },
    { $push: { members: { userId, role } } },
  );
  await bumpVersion(`workspace:${workspace.id}`);
  await Audit.create({ workspaceId: workspace._id, actorId, action: 'member.added', targetId: userId, to: role });
  await accessChanged(userId);
}

workspaceRouter.post(
  '/workspaces/:id/members',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId, 'admin');
    const { userId, role } = parse(addMemberSchema, req.body);
    const domain = await domainOf(req.userId);
    if (!domain || (await domainOf(userId)) !== domain) throw forbidden('You can only add people from your company domain');
    if (roleOf(workspace, userId)) throw conflict('That person is already a member');
    await join(workspace, userId, role, req.userId);
    res.status(204).end();
  }),
);

/** Creates a company account for a colleague and returns its one-time password to the admin. */
workspaceRouter.post(
  '/workspaces/:id/teammates',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId, 'admin');
    const { name, email, role } = parse(createTeammateSchema, req.body);
    const domain = await domainOf(req.userId);
    if (!domain || companyDomain(email) !== domain) throw forbidden('New accounts must use your company domain');
    if (await User.exists({ email })) throw conflict('An account with that email already exists');
    const password = randomToken().slice(0, 14);
    const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, isTest ? 4 : 12) });
    await join(workspace, user.id, role, req.userId);
    res.status(201).json({ email, password });
  }),
);

workspaceRouter.post(
  '/workspaces/:id/invites',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId, 'admin');
    const { email, role } = parse(inviteSchema, req.body);
    const existing = await User.findOne({ email });
    if (existing && roleOf(workspace, existing.id)) throw conflict('That person is already a member');
    const token = randomToken();
    await Invite.deleteMany({ workspaceId: workspace._id, email, acceptedAt: null });
    await Invite.create({
      workspaceId: workspace._id,
      email,
      role,
      tokenHash: sha256(token),
      invitedBy: req.userId,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    });
    await Audit.create({ workspaceId: workspace._id, actorId: req.userId, action: 'member.invited', targetId: email, to: role });
    // No mail provider is configured yet, so the inviter shares this link.
    res.status(201).json({ inviteUrl: `${appUrl}/invite/${token}` });
  }),
);

async function findInvite(token: string) {
  const invite = await Invite.findOne({ tokenHash: sha256(token), acceptedAt: null, expiresAt: { $gt: new Date() } });
  if (!invite) throw notFound('Invitation');
  return invite;
}

workspaceRouter.get(
  '/invites/:token',
  h(async (req, res) => {
    const invite = await findInvite(req.params.token!);
    const workspace = await Workspace.findById(invite.workspaceId);
    if (!workspace) throw notFound('Invitation');
    res.json({ invite: { workspaceName: workspace.name, email: invite.email, role: invite.role } });
  }),
);

workspaceRouter.post(
  '/invites/:token/accept',
  h(async (req, res) => {
    const invite = await findInvite(req.params.token!);
    const user = await User.findById(req.userId);
    if (user?.email !== invite.email) throw forbidden(`This invitation was sent to ${invite.email}`);
    await Workspace.updateOne(
      { _id: invite.workspaceId, 'members.userId': { $ne: user._id } },
      { $push: { members: { userId: user._id, role: invite.role } } },
    );
    await bumpVersion(`workspace:${invite.workspaceId}`);
    invite.acceptedAt = new Date();
    await invite.save();
    await Audit.create({ workspaceId: invite.workspaceId, actorId: req.userId, action: 'member.joined', targetId: req.userId, to: invite.role });
    res.json({ workspaceId: String(invite.workspaceId) });
  }),
);

workspaceRouter.patch(
  '/workspaces/:id/members/:userId',
  h(async (req, res) => {
    const { workspace, role: myRole } = await workspaceAccess(idParam(req), req.userId, 'admin');
    const targetId = idParam(req, 'userId');
    const { role } = parse(updateMemberSchema, req.body);
    const member = workspace.members.find((m) => String(m.userId) === targetId);
    if (!member) throw notFound('Member');
    if (targetId === String(workspace.ownerId)) throw forbidden("The owner's role can only change by transferring ownership");
    if (role === 'owner') {
      if (!atLeast(myRole, 'owner')) throw forbidden('Only the owner can transfer ownership');
      workspace.members.find((m) => String(m.userId) === req.userId)!.role = 'admin';
      workspace.ownerId = member.userId;
    }
    const from = member.role;
    member.role = role;
    await workspace.save();
    await bumpVersion(`workspace:${workspace.id}`);
    await Audit.create({ workspaceId: workspace._id, actorId: req.userId, action: 'member.role', targetId, from, to: role });
    await accessChanged(targetId);
    res.status(204).end();
  }),
);

workspaceRouter.delete(
  '/workspaces/:id/members/:userId',
  h(async (req, res) => {
    const targetId = idParam(req, 'userId');
    const leaving = targetId === req.userId;
    const { workspace } = await workspaceAccess(idParam(req), req.userId, leaving ? 'viewer' : 'admin');
    if (targetId === String(workspace.ownerId)) throw badRequest('Transfer ownership before removing the owner');
    const member = workspace.members.find((m) => String(m.userId) === targetId);
    if (!member) throw notFound('Member');
    await Workspace.updateOne({ _id: workspace._id }, { $pull: { members: { userId: targetId } } });
    await Task.updateMany({ workspaceId: workspace._id }, { $pull: { assignees: targetId } });
    // That edit announces nothing, so the cached task lists of the workspace's projects are retired by hand.
    await Promise.all([
      bumpVersion(`workspace:${workspace.id}`),
      ...(await Project.distinct('_id', { workspaceId: workspace._id })).map((id) => bumpVersion(`project:${id}`)),
    ]);
    await Audit.create({ workspaceId: workspace._id, actorId: req.userId, action: 'member.removed', targetId, from: member.role });
    await accessChanged(targetId);
    res.status(204).end();
  }),
);
