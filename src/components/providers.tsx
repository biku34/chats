'use client';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { RequestError } from '@/lib/api';

const ToastContext = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

const PUBLIC = ['/login', '/register'];

function toLogin(err: unknown) {
  if (!(err instanceof RequestError) || err.status !== 401) return;
  const { pathname, search } = window.location;
  // The session is gone, so drop the hint that would send the next visit past the login screen.
  document.cookie = 'signed_in=; Max-Age=0; path=/';
  if (!PUBLIC.includes(pathname)) window.location.replace(`/login?next=${encodeURIComponent(pathname + search)}`);
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({ onError: toLogin }),
        mutationCache: new MutationCache({ onError: toLogin }),
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: (count, err) => count < 2 && !(err instanceof RequestError && err.status < 500),
          },
        },
      }),
  );
  const [toasts, setToasts] = useState<{ id: number; message: string }[]>([]);
  const toast = useCallback((message: string) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list, { id, message }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 5000);
  }, []);

  return (
    <QueryClientProvider client={client}>
      <ToastContext.Provider value={toast}>
        {children}
        <div aria-live="polite" className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex flex-col items-center gap-2 sm:items-end">
          {toasts.map((t) => (
            <div key={t.id} className="max-w-sm animate-rise rounded-xl border border-line bg-raised px-4 py-2.5 text-[13px] font-medium shadow-lift">{t.message}</div>
          ))}
        </div>
      </ToastContext.Provider>
    </QueryClientProvider>
  );
}
