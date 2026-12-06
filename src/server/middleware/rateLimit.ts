import rateLimit, { type Store } from 'express-rate-limit';
import { isTest } from '../config/env';
import { RateHit } from '../models';

const WINDOW_MS = 60_000;

/** Counters live in MongoDB because serverless instances share no memory. */
function mongoStore(prefix: string): Store {
  return {
    async increment(key) {
      const now = new Date();
      const next = new Date(now.getTime() + WINDOW_MS);
      const live = { $gt: ['$resetAt', now] };
      const update = [
        { $set: { hits: { $cond: [live, { $add: ['$hits', 1] }, 1] }, resetAt: { $cond: [live, '$resetAt', next] } } },
      ];
      const run = () => RateHit.findOneAndUpdate({ _id: `${prefix}:${key}` }, update, { upsert: true, new: true }).lean();
      // Two first requests can race on the upsert; the second attempt finds the document.
      const doc = await run().catch(run);
      return { totalHits: doc!.hits!, resetTime: doc!.resetAt! };
    },
    async decrement(key) {
      await RateHit.updateOne({ _id: `${prefix}:${key}` }, { $inc: { hits: -1 } });
    },
    async resetKey(key) {
      await RateHit.deleteOne({ _id: `${prefix}:${key}` });
    },
  };
}

const limiter = (name: string, limit: number, byUser: boolean) =>
  rateLimit({
    windowMs: WINDOW_MS,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    store: mongoStore(name),
    skip: () => isTest,
    ...(byUser ? { keyGenerator: (req) => req.userId } : {}),
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in a minute.' } },
  });

export const authLimiter = limiter('auth', 5, false);
export const sessionLimiter = limiter('session', 60, false);
export const apiLimiter = limiter('api', 100, true);
export const uploadLimiter = limiter('upload', 60, true);
