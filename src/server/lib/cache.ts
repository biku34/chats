import { logger } from './logger';
import { redis } from './redis';

/**
 * Read cache on Redis, kept honest by versions instead of by guessing what a write touches.
 *
 * Every scope (a project, a workspace) has a version number that any write to it bumps. A cached
 * value remembers the version it was computed under and is only used while that is still current, so
 * a stale copy can never be served after a write, even when a slow reader stores it late.
 * The expiry below is only a safety net. Redis trouble never fails a request: it computes instead.
 */
interface Client {
  pipeline: () => { get: (key: string) => unknown; exec: () => Promise<unknown[]> };
  set: (key: string, value: unknown, options: { ex: number }) => Promise<unknown>;
  incr: (key: string) => Promise<number>;
  expire: (key: string, seconds: number) => Promise<unknown>;
}

let client: Client | null = redis as unknown as Client | null;
/** Lets tests stand in a fake Redis, or switch caching off with null. */
export const setCacheClient = (next: Client | null) => { client = next; };

const VERSION_TTL = 7 * 24 * 3600;
/** Upstash refuses requests past 1 MB, so very large results are simply not cached. */
const MAX_BYTES = 700_000;

interface Entry<T> { v: number; data: T }

export async function cached<T>(scope: string, variant: string, ttlSeconds: number, compute: () => Promise<T>): Promise<T> {
  if (!client) return compute();
  const versionKey = `v:${scope}`;
  const dataKey = `c:${scope}:${variant}`;
  let version = 0;
  try {
    const batch = client.pipeline();
    batch.get(versionKey);
    batch.get(dataKey);
    const [current, entry] = (await batch.exec()) as [number | null, Entry<T> | null];
    version = Number(current ?? 0);
    if (entry && entry.v === version) return entry.data;
  } catch (err) {
    logger.warn({ err }, 'cache read failed');
    return compute();
  }
  // The version was read before the data, so a write that lands meanwhile leaves this copy unusable.
  const data = await compute();
  try {
    if (JSON.stringify(data).length <= MAX_BYTES) await client.set(dataKey, { v: version, data }, { ex: ttlSeconds });
  } catch (err) {
    logger.warn({ err }, 'cache write failed');
  }
  return data;
}

/** Makes everything cached under the scope stale. Call it after the write is saved. */
export async function bumpVersion(scope: string) {
  if (!client) return;
  try {
    const key = `v:${scope}`;
    await client.incr(key);
    await client.expire(key, VERSION_TTL);
  } catch (err) {
    logger.warn({ err }, 'cache bump failed');
  }
}
