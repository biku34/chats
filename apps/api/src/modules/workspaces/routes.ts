import { Router } from 'express';
import { createWorkspaceSchema, inviteSchema, updateMemberSchema, type MemberDto, type Role } from '@chats/shared';
import { clientOrigins } from '../../config/env';
import { purgeTasks } from '../../jobs/purge';
import { atLeast, roleOf, workspaceAccess } from '../../lib/access';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { h, idParam, parse } from '../../lib/http';
import { Audit, Invite, Project, Task, User, Workspace, type WorkspaceDoc } from '../../models';
import { resetUserRooms } from '../../sockets/realtime';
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
    await workspace.deleteOne();
    workspace.members.forEach((m) => resetUserRooms(String(m.userId)));
    res.status(204).end();
  }),
);

workspaceRouter.get(
  '/workspaces/:id/members',
  h(async (req, res) => {
    const { workspace } = await workspaceAccess(idParam(req), req.userId);
    const users = await User.find({ _id: { $in: workspace.members.map((m) => m.userId) } }).lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const members: MemberDto[] = workspace.members.flatMap((m) => {
      const u = byId.get(String(m.userId));
      return u ? [{ userId: String(m.userId), name: u.name, email: u.email, role: m.role as Role }] : [];
    });
    res.json({ members });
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
    res.status(201).json({ inviteUrl: `${clientOrigins[0]}/invite/${token}` });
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
    await Audit.create({ workspaceId: workspace._id, actorId: req.userId, action: 'member.role', targetId, from, to: role });
    resetUserRooms(targetId);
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
    await Audit.create({ workspaceId: workspace._id, actorId: req.userId, action: 'member.removed', targetId, from: member.role });
    resetUserRooms(targetId);
    res.status(204).end();
  }),
);
