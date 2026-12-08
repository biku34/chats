import { Redis } from '@upstash/redis';
import { env, isTest } from '../config/env';

/** Upstash Redis when configured (always in production); null in tests and bare local setups. */
export const redis =
  !isTest && env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN })
    : null;
