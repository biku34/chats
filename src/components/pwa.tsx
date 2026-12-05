'use client';
import { useEffect, useSyncExternalStore } from 'react';

interface InstallEvent extends Event { prompt: () => Promise<void> }

let pending: InstallEvent | null = null;
const watchers = new Set<() => void>();
const publish = () => watchers.forEach((w) => w());

/** Registers the service worker and holds on to the browser's install offer. */
export function Pwa() {
  useEffect(() => {
    // In development a service worker would serve stale builds.
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    }
    const offer = (e: Event) => { e.preventDefault(); pending = e as InstallEvent; publish(); };
    const done = () => { pending = null; publish(); };
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', done);
    };
  }, []);
  return null;
}

/** A function that opens the install prompt, or null when the browser is not offering one. */
export function useInstall() {
  const available = useSyncExternalStore(
    (w) => { watchers.add(w); return () => watchers.delete(w); },
    () => pending !== null,
    () => false,
  );
  return available ? async () => { const event = pending; pending = null; publish(); await event?.prompt(); } : null;
}
