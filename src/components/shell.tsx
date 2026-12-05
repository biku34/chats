'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import type { NotificationDto } from '@/shared';
import { api, errorText } from '@/lib/api';
import { when } from '@/lib/format';
import { useMe, useWorkspaces } from '@/lib/queries';
import { closeRealtime, useLiveEvents } from '@/lib/realtime';
import { useToast } from './providers';
import { Avatar, ErrorNote, Loading } from './ui';

const TEXT: Record<NotificationDto['type'], string> = {
  assigned: 'assigned you to', mentioned: 'mentioned you in', status: 'changed the status of', message: 'wrote in',
};

function Notifications() {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ notifications: NotificationDto[]; unread: number }>('/notifications'),
  });
  const reload = () => void client.invalidateQueries({ queryKey: ['notifications'] });
  useLiveEvents({
    'notification:new': (n: NotificationDto) => { toast(`${n.actorName} ${TEXT[n.type]} ${n.taskKey}`); reload(); },
    'access:changed': () => void client.invalidateQueries(),
  });
  const markRead = (ids?: string[]) =>
    api('/notifications/read', { method: 'PATCH', body: { ids } }).then(reload).catch((e) => toast(errorText(e)));
  const unread = data?.unread ?? 0;

  return (
    <div className="relative" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button className="btn" aria-expanded={open} aria-label={`Notifications, ${unread} unread`} onClick={() => setOpen(!open)}>
        🔔{unread > 0 && <span className="rounded-full bg-accent px-1.5 text-xs text-accent-fg">{unread}</span>}
      </button>
      {open && (
        <div className="card fixed inset-x-2 top-14 z-30 max-h-[70vh] overflow-y-auto shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <strong className="text-sm">Notifications</strong>
            <button className="btn px-2 py-0.5 text-xs" disabled={!unread} onClick={() => void markRead()}>Mark all read</button>
          </div>
          {!data?.notifications.length && <p className="p-3 text-sm text-muted">Nothing yet.</p>}
          <ul>
            {data?.notifications.map((n) => (
              <li key={n.id} className="border-b border-line last:border-0">
                <button className={`w-full px-3 py-2 text-left text-sm hover:bg-sunken ${n.readAt ? 'text-muted' : 'font-medium'}`}
                  onClick={() => { setOpen(false); if (!n.readAt) void markRead([n.id]); router.push(`/t/${n.taskId}`); }}>
                  {!n.readAt && <span className="mr-1 text-accent">●</span>}
                  {n.actorName} {TEXT[n.type]} <b>{n.taskKey}</b> {n.taskTitle}
                  <span className="block text-xs font-normal text-muted">{when(n.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function toggleTheme() {
  const dark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('theme', dark ? 'dark' : 'light');
}

/** Signed-in page frame. Redirects to login (via the query cache) when there is no session. */
export function Shell({ children, workspaceId }: { children: ReactNode; workspaceId?: string }) {
  const me = useMe();
  const workspaces = useWorkspaces();
  const router = useRouter();
  const client = useQueryClient();
  const toast = useToast();
  const workspace = workspaces.data?.find((w) => w.id === workspaceId);

  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch (e) { return toast(errorText(e)); }
    closeRealtime();
    client.clear();
    router.replace('/login');
  }

  if (me.isError) return <div className="p-6"><ErrorNote>{errorText(me.error)}</ErrorNote></div>;
  if (!me.data) return <Loading />;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <Link href="/" className="font-bold text-accent">Chats</Link>
        {workspace && (
          <>
            <span className="text-muted">/</span>
            <Link href={`/w/${workspace.id}`} className="max-w-40 truncate text-sm font-medium">{workspace.name}</Link>
            <Link href={`/w/${workspace.id}/settings`} className="text-sm text-muted underline">Members</Link>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Notifications />
          <button className="btn" onClick={toggleTheme} aria-label="Toggle dark theme">◐</button>
          <span className="hidden sm:inline-flex"><Avatar name={me.data.name} /></span>
          <button className="btn" onClick={() => void logout()}>Log out</button>
        </div>
      </header>
      <main className="flex-1 p-3 sm:p-5">{children}</main>
    </div>
  );
}
