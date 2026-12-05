'use client';
import { useEffect, useRef } from 'react';
import { api } from './api';

type Scope = 'project' | 'task';
type Listener = (payload: any) => void;

const listeners = new Map<string, Set<Listener>>();
const resyncs = new Set<() => void>();
const rooms: Partial<Record<Scope, string>> = {};
const seen = new Set<string>();
let source: EventSource | null = null;
let cursor = '';
let scheduled: ReturnType<typeof setTimeout> | undefined;
let users = 0;

const dispatch = (event: string, payload: unknown) => listeners.get(event)?.forEach((l) => l(payload));

function open() {
  source?.close();
  source = null;
  if (!users) return;
  const params = new URLSearchParams({ ...rooms, ...(cursor ? { since: cursor } : {}) });
  const es = new EventSource(`/api/v1/stream?${params}`);
  let first = true;
  es.onmessage = (message) => {
    cursor = message.lastEventId || cursor;
    const data = JSON.parse(message.data) as { id?: string; event: string; payload: unknown };
    if (data.event === 'ready') {
      // Re-read once per new subscription; routine reconnects replay from the cursor instead.
      if (first) resyncs.forEach((r) => r());
      first = false;
      return;
    }
    if (data.id) {
      if (seen.has(data.id)) return;
      seen.add(data.id);
      if (seen.size > 2000) seen.delete(seen.values().next().value!);
    }
    dispatch(data.event, data.payload);
    if (data.event === 'access:changed') schedule();
  };
  es.onerror = () => {
    // EventSource retries dropped connections itself, but gives up on an HTTP error such as an expired token.
    if (es.readyState !== EventSource.CLOSED || source !== es) return;
    void api('/me').catch(() => {}).finally(() => source === es && schedule(3000));
  };
  source = es;
}

function schedule(delay = 50) {
  clearTimeout(scheduled);
  scheduled = setTimeout(open, delay);
}

export function closeRealtime() {
  clearTimeout(scheduled);
  source?.close();
  source = null;
  cursor = '';
  seen.clear();
}

/** Subscribes to live events; handlers may change between renders without resubscribing. */
export function useLiveEvents(handlers: Record<string, Listener>) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const names = Object.keys(handlers).join();
  useEffect(() => {
    const bound = names.split(',').map((name) => {
      const fn: Listener = (p) => ref.current[name]?.(p);
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
      return [name, fn] as const;
    });
    users += 1;
    if (!source) schedule();
    return () => {
      bound.forEach(([name, fn]) => listeners.get(name)?.delete(fn));
      users -= 1;
      if (!users) schedule();
    };
  }, [names]);
}

/** Adds a project or task to the stream while the calling page is open. */
export function useRoom(scope: Scope, id: string, resync: () => void) {
  const ref = useRef(resync);
  ref.current = resync;
  useEffect(() => {
    const run = () => ref.current();
    resyncs.add(run);
    rooms[scope] = id;
    schedule();
    return () => {
      resyncs.delete(run);
      if (rooms[scope] === id) delete rooms[scope];
      schedule();
    };
  }, [scope, id]);
}
