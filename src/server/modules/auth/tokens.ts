import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env, isProd } from '../../config/env';
import { unauthorized } from '../../lib/errors';
import { Session } from '../../models';

const ACCESS_SECONDS = 15 * 60;
const REFRESH_SECONDS = 7 * 24 * 60 * 60;
/** Two tabs refreshing at once must not look like token theft. */
const REUSE_GRACE_MS = 10_000;

type Use = 'access' | 'refresh';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');

const base: CookieOptions = { secure: isProd, sameSite: 'lax' };
const refreshPath = '/api/v1/auth';
const secretFor = (use: Use) => (use === 'refresh' ? env.JWT_REFRESH_SECRET : env.JWT_SECRET);

const sign = (userId: string, use: Use, seconds: number) =>
  jwt.sign({ use, jti: randomUUID() }, secretFor(use), { subject: userId, expiresIn: seconds, algorithm: 'HS256' });

function verify(token: string, use: Use): string {
  const payload = jwt.verify(token, secretFor(use), { algorithms: ['HS256'] }) as jwt.JwtPayload;
  if (payload.use !== use || !payload.sub) throw unauthorized();
  return payload.sub;
}

export const verifyAccessToken = (t: string) => verify(t, 'access');

export function setCsrfCookie(res: Response) {
  const token = randomToken();
  res.cookie('csrf', token, { ...base, path: '/', maxAge: REFRESH_SECONDS * 1000 });
  return token;
}

export async function startSession(res: Response, userId: string, family: string = randomUUID()) {
  const refresh = sign(userId, 'refresh', REFRESH_SECONDS);
  await Session.create({
    userId,
    family,
    tokenHash: sha256(refresh),
    expiresAt: new Date(Date.now() + REFRESH_SECONDS * 1000),
  });
  res.cookie('access', sign(userId, 'access', ACCESS_SECONDS), {
    ...base,
    httpOnly: true,
    path: '/',
    maxAge: ACCESS_SECONDS * 1000,
  });
  res.cookie('refresh', refresh, { ...base, httpOnly: true, path: refreshPath, maxAge: REFRESH_SECONDS * 1000 });
  // Not a credential: only tells the page router to skip straight past the login screen.
  res.cookie('signed_in', '1', { ...base, path: '/', maxAge: REFRESH_SECONDS * 1000 });
}

const revokeFamily = (family: string) =>
  // An epoch timestamp puts revoked tokens outside the reuse grace window.
  Session.updateMany({ family }, { revokedAt: new Date(0) });

export async function rotateSession(res: Response, token: string | undefined) {
  if (!token) throw unauthorized();
  try {
    verify(token, 'refresh');
  } catch {
    throw unauthorized('Session expired');
  }
  const tokenHash = sha256(token);
  const session = await Session.findOneAndUpdate({ tokenHash, revokedAt: null }, { revokedAt: new Date() });
  if (!session) {
    const used = await Session.findOne({ tokenHash });
    if (used?.revokedAt && Date.now() - used.revokedAt.getTime() > REUSE_GRACE_MS) await revokeFamily(used.family);
    throw unauthorized('Session expired');
  }
  await startSession(res, String(session.userId), session.family);
}

export async function endSession(res: Response, token: string | undefined) {
  if (token) {
    const session = await Session.findOne({ tokenHash: sha256(token) });
    if (session) await revokeFamily(session.family);
  }
  res.clearCookie('access', { ...base, path: '/' });
  res.clearCookie('refresh', { ...base, path: refreshPath });
  res.clearCookie('signed_in', { ...base, path: '/' });
}
