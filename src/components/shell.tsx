'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { changePasswordSchema, type NotificationDto, type UserDto } from '@/shared';
import { api, errorText, RequestError } from '@/lib/api';
import { when } from '@/lib/format';
import { useMe, useWorkspaces } from '@/lib/queries';
import { closeRealtime, useLiveEvents } from '@/lib/realtime';
import { Icon, Logo, type IconName } from './icons';
import { useToast } from './providers';
import { useInstall } from './pwa';
import { Avatar, ErrorNote, Loading, Modal, Popover } from './ui';

const TEXT: Record<NotificationDto['type'], string> = {
  assigned: 'assigned you to', mentioned: 'mentioned you in', status: 'changed the status of', message: 'wrote in',
};

function Notifications() {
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
    <Popover label={`Notifications, ${unread} unread`} align="right" panel="sm:w-96" className="btn btn-ghost btn-icon relative"
      trigger={<><Icon name="bell" size={18} />{unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 animate-pop items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-fg">{unread > 9 ? '9+' : unread}</span>}</>}>
      {(close) => (
        <div>
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <strong className="text-sm">Inbox</strong>
            <button type="button" className="btn btn-ghost btn-sm" disabled={!unread} onClick={() => void markRead()}>Mark all read</button>
          </div>
          {!data?.notifications.length && <p className="px-2.5 py-8 text-center text-[13px] text-muted">You’re all caught up.</p>}
          <ul className="max-h-[60dvh] overflow-y-auto">
            {data?.notifications.map((n) => (
              <li key={n.id}>
                <button type="button" className="menu-item items-start py-2.5"
                  onClick={() => { close(); if (!n.readAt) void markRead([n.id]); router.push(`/t/${n.taskId}`); }}>
                  <Avatar name={n.actorName} />
                  <span className={`min-w-0 flex-1 leading-snug ${n.readAt ? 'text-muted' : ''}`}>
                    <b className="font-semibold">{n.actorName}</b> {TEXT[n.type]} <b className="font-semibold">{n.taskKey}</b>
                    <span className="block truncate text-xs text-muted">{n.taskTitle} · {when(n.createdAt)}</span>
                  </span>
                  {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Popover>
  );
}

function toggleTheme() {
  const dark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('theme', dark ? 'dark' : 'light');
}

function PasswordModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = changePasswordSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    setBusy(true);
    setError('');
    try {
      await api('/auth/password', { method: 'POST', body: parsed.data });
      toast('Password changed');
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
  return (
    <Modal title="Change password" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-3">
        <label className="block"><span className="label">Current password</span><input name="currentPassword" type="password" autoComplete="current-password" className="field" autoFocus /></label>
        <label className="block"><span className="label">New password</span><input name="newPassword" type="password" autoComplete="new-password" className="field" /></label>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></div>
      </form>
    </Modal>
  );
}

function UserMenu({ me, compact, tab }: { me: UserDto; compact?: boolean; tab?: boolean }) {
  const router = useRouter();
  const client = useQueryClient();
  const toast = useToast();
  const install = useInstall();
  const [password, setPassword] = useState(false);
  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch (e) { return toast(errorText(e)); }
    closeRealtime();
    client.clear();
    router.replace('/login');
  }
  return (
    <>
      <Popover label="Your account" side="top" align={compact || tab ? 'right' : 'left'} panel="sm:w-60"
        className={tab ? 'tab-item' : compact ? 'rounded-full' : 'flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-sunken'}
        trigger={tab ? <><Avatar name={me.name} size="sm" /><span>You</span></> : compact ? <Avatar name={me.name} size="lg" /> : (
          <><Avatar name={me.name} size="lg" /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{me.name}</span><span className="block truncate text-xs text-muted">{me.email}</span></span></>
        )}>
        {(close) => (
          <>
            <p className="truncate px-2.5 py-1.5 text-xs text-muted">{me.email}</p>
            <button type="button" className="menu-item" onClick={toggleTheme}><Icon name="moon" />Switch theme</button>
            {install && <button type="button" className="menu-item" onClick={() => { close(); void install(); }}><Icon name="download" />Install SAM</button>}
            <button type="button" className="menu-item" onClick={() => { close(); setPassword(true); }}><Icon name="key" />Change password</button>
            <button type="button" className="menu-item text-red-600 dark:text-red-400" onClick={() => void logout()}><Icon name="logout" />Log out</button>
          </>
        )}
      </Popover>
      {password && <PasswordModal onClose={() => setPassword(false)} />}
    </>
  );
}

function Sidebar({ me, workspaceId, onNavigate }: { me: UserDto; workspaceId: string; onNavigate: () => void }) {
  const workspaces = useWorkspaces().data ?? [];
  const path = usePathname() ?? '';
  const router = useRouter();
  const workspace = workspaces.find((w) => w.id === workspaceId);
  const link = (href: string, icon: IconName, label: string) => (
    <Link href={href} aria-current={path === href ? 'page' : undefined} className={`nav-item ${path === href ? 'nav-on' : ''}`}><Icon name={icon} className="text-faint" />{label}</Link>
  );

  return (
    <nav aria-label="Workspace" onClick={(e) => (e.target as HTMLElement).closest('a') && onNavigate()} className="safe-top flex h-full flex-col bg-panel">
      <div className="p-2.5">
        <Popover label="Switch workspace" panel="sm:w-60" className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-sunken"
          trigger={<><Logo size={32} /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{workspace?.name ?? '…'}</span><span className="block text-xs capitalize text-muted">{workspace?.role}</span></span><Icon name="chevronDown" className="text-faint" /></>}>
          {(close) => (
            <>
              {workspaces.map((w) => (
                <button key={w.id} type="button" className="menu-item" onClick={() => { close(); onNavigate(); router.push(`/w/${w.id}`); }}>
                  <span className="min-w-0 flex-1 truncate">{w.name}</span>{w.id === workspaceId && <Icon name="check" className="text-accent" />}
                </button>
              ))}
              <button type="button" className="menu-item border-t border-line text-muted" onClick={() => { close(); onNavigate(); router.push('/?new=1'); }}><Icon name="plus" />New workspace</button>
            </>
          )}
        </Popover>
      </div>

      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-3">
        {link(`/w/${workspaceId}`, 'board', 'Dashboard')}
        {link(`/w/${workspaceId}/people`, 'users', 'Team')}
      </div>

      <div className="safe-bottom border-t border-line p-2.5"><UserMenu me={me} /></div>
    </nav>
  );
}

/**
 * Signed-in app frame. With a workspace it shows the sidebar (a drawer on small screens).
 * Redirects to login, through the query cache, when there is no session.
 */
export function Shell({ children, workspaceId, title, tabs, actions, fill }: {
  children: ReactNode; workspaceId?: string; projectId?: string; person?: string | null;
  title?: ReactNode; tabs?: ReactNode; actions?: ReactNode; fill?: boolean;
}) {
  const me = useMe();
  const path = usePathname();
  const [drawer, setDrawer] = useState(false);
  useEffect(() => setDrawer(false), [path]);

  // Signed out: the redirect to the login page is already on its way, so show nothing alarming.
  if (me.isError) return me.error instanceof RequestError && me.error.status === 401 ? <Loading /> : <div className="p-6"><ErrorNote>{errorText(me.error)}</ErrorNote></div>;
  if (!me.data) return <FrameSkeleton workspace={Boolean(workspaceId)} />;

  if (!workspaceId) {
    return (
      <div className="safe-x flex min-h-dvh flex-col">
        <header className="safe-top sticky top-0 z-20 border-b border-line bg-panel/85 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-5xl items-center gap-2.5 px-4">
            <Link href="/" className="flex items-center gap-2.5 font-bold tracking-tight"><Logo />SAM</Link>
            <div className="ml-auto flex items-center gap-1"><Notifications /><UserMenu me={me.data} compact /></div>
          </div>
        </header>
        <main className="safe-bottom flex-1 px-4 py-6 sm:py-10">{children}</main>
      </div>
    );
  }

  const sidebar = <Sidebar me={me.data} workspaceId={workspaceId} onNavigate={() => setDrawer(false)} />;
  return (
    <div className="safe-x flex h-dvh overflow-hidden">
      <aside className="hidden w-64 shrink-0 border-r border-line lg:block">{sidebar}</aside>
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" onKeyDown={(e) => e.key === 'Escape' && setDrawer(false)}>
          <button type="button" className="absolute inset-0 animate-fade bg-black/50 backdrop-blur-sm" aria-label="Close menu" onClick={() => setDrawer(false)} />
          <aside className="relative h-full w-[min(19rem,85vw)] animate-drawer border-r border-line bg-panel pl-[env(safe-area-inset-left)] shadow-lift">{sidebar}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="safe-top shrink-0 border-b border-line bg-panel">
          <div className="flex min-h-14 items-center gap-2 px-2.5 sm:px-4">
            <button type="button" className="btn btn-ghost btn-icon lg:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}><Icon name="menu" size={20} /></button>
            <div className="min-w-0 flex-1">{title}</div>
            {tabs && <div className="hidden md:block">{tabs}</div>}
            {actions}
            <Notifications />
          </div>
          {tabs && <div className="flex justify-center px-2.5 pb-2 md:hidden">{tabs}</div>}
        </header>
        <main className={fill ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto p-3 pb-6 sm:p-6'}>{children}</main>
        {/* Phones and the installed app get app-style tabs at the bottom, in thumb reach. */}
        <nav aria-label="Sections" className="shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:hidden">
          <div className="grid h-14 grid-cols-3">
            {([[`/w/${workspaceId}`, 'board', 'Tasks'], [`/w/${workspaceId}/people`, 'users', 'Team']] as const).map(([href, icon, label]) => (
              <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className={`tab-item ${path === href ? 'text-accent' : ''}`}>
                <Icon name={icon} size={20} />{label}
              </Link>
            ))}
            <UserMenu me={me.data} tab />
          </div>
        </nav>
      </div>
    </div>
  );
}

/**
 * The app's frame while the account loads: the same sidebar, header and tab bar, with the page's
 * placeholder content inside, so the first paint already looks like the app and nothing jumps.
 */
function FrameSkeleton({ workspace }: { workspace: boolean }) {
  const bar = (w: string) => <span className={`block h-3 animate-pulse rounded bg-sunken ${w}`} />;
  return (
    <div className="safe-x flex h-dvh overflow-hidden" aria-busy="true">
      {workspace && (
        <aside className="hidden w-64 shrink-0 flex-col gap-4 border-r border-line bg-panel p-4 lg:flex">
          <div className="flex items-center gap-2.5"><Logo size={32} />{bar('w-24')}</div>
          {bar('w-32')}{bar('w-20')}
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="safe-top flex min-h-14 shrink-0 items-center gap-3 border-b border-line bg-panel px-4">
          {!workspace && <Logo />}<span className="space-y-1.5">{bar('w-24')}{bar('w-36')}</span>
        </header>
        <main className="min-h-0 flex-1 overflow-hidden p-3 sm:p-6"><Loading /></main>
        {workspace && <div className="h-14 shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:hidden" />}
      </div>
    </div>
  );
}

export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <h1 className="truncate text-sm font-semibold leading-tight">{children}</h1>
      {sub && <p className="truncate text-xs text-muted">{sub}</p>}
    </div>
  );
}
