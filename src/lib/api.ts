import type { ApiError } from '@/shared';

export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const readCookie = (name: string) => document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))?.[1];

let pendingCsrf: Promise<string> | null = null;
/** Several first writes at once share a single token request. */
function csrfToken() {
  const existing = readCookie('csrf');
  if (existing) return Promise.resolve(existing);
  return (pendingCsrf ??= fetch('/api/v1/auth/csrf')
    .then(async (res) => {
      if (!res.ok) throw new RequestError(res.status, 'UNAVAILABLE', 'Cannot reach the server');
      return ((await res.json()) as { csrfToken: string }).csrfToken;
    })
    .finally(() => (pendingCsrf = null)));
}

let refreshing: Promise<boolean> | null = null;
const refresh = () =>
  (refreshing ??= send('POST', '/auth/refresh')
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => (refreshing = null)));

async function send(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['x-csrf-token'] = await csrfToken();
  const file = body instanceof Blob;
  if (body !== undefined) headers['content-type'] = file ? body.type || 'application/octet-stream' : 'application/json';
  return fetch(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : file ? body : JSON.stringify(body) });
}

const inFlight = new Map<string, Promise<unknown>>();

/**
 * Calls the API. Identical reads that are already on their way share one request, so components
 * asking for the same thing at the same moment never cause duplicate calls.
 */
export function api<T = void>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  if ((options.method ?? 'GET') !== 'GET') return request<T>(path, options);
  const running = inFlight.get(path);
  if (running) return running as Promise<T>;
  const next = request<T>(path, options).finally(() => inFlight.delete(path));
  inFlight.set(path, next);
  return next;
}

async function request<T>(path: string, options: { method?: string; body?: unknown }): Promise<T> {
  const method = options.method ?? 'GET';
  let res = await send(method, path, options.body);
  const isCredentialCall = path === '/auth/login' || path === '/auth/register';
  if (res.status === 401 && !isCredentialCall) {
    // Even if our refresh loses a race with another tab, the retry picks up that tab's new cookie.
    await refresh();
    res = await send(method, path, options.body);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (data as ApiError | null)?.error;
    throw new RequestError(res.status, error?.code ?? 'ERROR', error?.message ?? 'Cannot reach the server');
  }
  return data as T;
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');
