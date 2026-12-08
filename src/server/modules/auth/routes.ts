import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { changePasswordSchema, companyDomain, loginSchema, registerSchema } from '@/shared';
import { isTest } from '../../config/env';
import { domainOf, onDomain } from '../../lib/domain';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../../lib/errors';
import { h, parse } from '../../lib/http';
import { toUser } from '../../lib/serialize';
import { requireAuth } from '../../middleware/auth';
import { authLimiter, sessionLimiter } from '../../middleware/rateLimit';
import { Invite, Session, User } from '../../models';
import { endSession, rotateSession, setCsrfCookie, sha256, startSession } from './tokens';

const COST = isTest ? 4 : 12;
const dummyHash = bcrypt.hashSync('timing-equaliser', COST);

export const authRouter = Router();

authRouter.get('/auth/csrf', (_req, res) => {
  res.json({ csrfToken: setCsrfCookie(res) });
});

/**
 * Addresses are not verified by email yet, and colleagues can see each other. So once a company
 * domain has an account, new ones need an invitation from someone on that domain.
 */
async function assertMayJoinDomain(email: string, token: string | undefined) {
  const domain = companyDomain(email);
  if (!domain || !(await User.exists({ email: onDomain(domain) }))) return;
  const invite = token
    ? await Invite.findOne({ tokenHash: sha256(token), email, acceptedAt: null, expiresAt: { $gt: new Date() } })
    : null;
  if (invite && (await domainOf(invite.invitedBy)) === domain) return;
  throw forbidden(`@${domain} is a company account. Ask your workspace admin to add you.`);
}

authRouter.post(
  '/auth/register',
  authLimiter,
  h(async (req, res) => {
    const { name, email, password, invite } = parse(registerSchema, req.body);
    await assertMayJoinDomain(email, invite);
    if (await User.exists({ email })) throw conflict('An account with that email already exists');
    const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, COST) });
    await startSession(res, user.id);
    res.status(201).json({ user: toUser(user) });
  }),
);

/** "ansh" finds ansh@chats.com, but only when no other account shares that name. */
async function byUsername(name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = await User.find({ email: new RegExp(`^${escaped}@`) }).limit(2);
  return matches.length === 1 ? matches[0]! : null;
}

authRouter.post(
  '/auth/login',
  authLimiter,
  h(async (req, res) => {
    const { email: login, password } = parse(loginSchema, req.body);
    const user = login.includes('@') ? await User.findOne({ email: login }) : await byUsername(login);
    const ok = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
    if (!user || !ok) throw unauthorized('Incorrect email, username or password');
    await startSession(res, user.id);
    res.json({ user: toUser(user) });
  }),
);

authRouter.post(
  '/auth/refresh',
  sessionLimiter,
  h(async (req, res) => {
    await rotateSession(res, req.cookies?.refresh);
    res.status(204).end();
  }),
);

authRouter.post(
  '/auth/logout',
  sessionLimiter,
  h(async (req, res) => {
    await endSession(res, req.cookies?.refresh);
    res.status(204).end();
  }),
);


authRouter.post(
  '/auth/password',
  authLimiter,
  requireAuth,
  h(async (req, res) => {
    const { currentPassword, newPassword } = parse(changePasswordSchema, req.body);
    const user = await User.findById(req.userId);
    if (!user) throw notFound('User');
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw badRequest('Your current password is incorrect');
    user.passwordHash = await bcrypt.hash(newPassword, COST);
    await user.save();
    // Every other device has to sign in again.
    await Session.deleteMany({ userId: user._id });
    await startSession(res, user.id);
    res.status(204).end();
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  h(async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) throw notFound('User');
    res.json({ user: toUser(user) });
  }),
);
