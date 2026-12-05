import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { loginSchema, registerSchema } from '@chats/shared';
import { isTest } from '../../config/env';
import { conflict, notFound, unauthorized } from '../../lib/errors';
import { h, parse } from '../../lib/http';
import { toUser } from '../../lib/serialize';
import { requireAuth } from '../../middleware/auth';
import { authLimiter, sessionLimiter } from '../../middleware/rateLimit';
import { User } from '../../models';
import { endSession, rotateSession, setCsrfCookie, signSocketToken, startSession } from './tokens';

const COST = isTest ? 4 : 12;
const dummyHash = bcrypt.hashSync('timing-equaliser', COST);

export const authRouter = Router();

authRouter.get('/auth/csrf', (_req, res) => {
  res.json({ csrfToken: setCsrfCookie(res) });
});

authRouter.post(
  '/auth/register',
  authLimiter,
  h(async (req, res) => {
    const { name, email, password } = parse(registerSchema, req.body);
    if (await User.exists({ email })) throw conflict('An account with that email already exists');
    const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, COST) });
    await startSession(res, user.id);
    res.status(201).json({ user: toUser(user) });
  }),
);

authRouter.post(
  '/auth/login',
  authLimiter,
  h(async (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const user = await User.findOne({ email });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
    if (!user || !ok) throw unauthorized('Incorrect email or password');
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

authRouter.get('/auth/socket-token', requireAuth, (req, res) => {
  res.json({ token: signSocketToken(req.userId) });
});

authRouter.get(
  '/me',
  requireAuth,
  h(async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) throw notFound('User');
    res.json({ user: toUser(user) });
  }),
);
