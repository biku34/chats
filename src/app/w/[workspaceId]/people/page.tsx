'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ROLES, type DirectoryDto, type Role } from '@/shared';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/providers';
import { PageTitle, Shell } from '@/components/shell';
import { Avatar, ErrorNote, Loading, Skeleton } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useMe, useMembers, useWorkspaces } from '@/lib/queries';

export default function People() {
  const { workspaceId } = useParams<{ workspaceId: string }>()!;
  const me = useMe().data;
  const members = useMembers(workspaceId);
  const role = useWorkspaces().data?.find((w) => w.id === workspaceId)?.role;
  const canManage = role === 'owner' || role === 'admin';
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const base = `/workspaces/${workspaceId}`;
  const [welcome, setWelcome] = useState(false);
  useEffect(() => setWelcome(new URLSearchParams(window.location.search).has('welcome')), []);
  const directory = useQuery({ queryKey: ['directory', workspaceId], enabled: canManage, staleTime: 0, queryFn: () => api<DirectoryDto>(`${base}/directory`) });
  const domain = directory.data?.domain;
  const outside = directory.data?.people.filter((p) => !p.member) ?? [];
  const [account, setAccount] = useState<{ email: string; password: string } | null>(null);
  const [link, setLink] = useState('');

  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['members', workspaceId] }),
    client.invalidateQueries({ queryKey: ['directory', workspaceId] }),
    client.invalidateQueries({ queryKey: ['workspaces'] }),
  ]);
  const add = useMutation({
    mutationFn: async (userIds: string[]) => {
      for (const userId of userIds) await api(`${base}/members`, { method: 'POST', body: { userId, role: 'member' } });
    },
    onSettled: refresh,
    onError: (e) => toast(errorText(e)),
  });
  const create = useMutation({
    mutationFn: (body: object) => api<{ email: string; password: string }>(`${base}/teammates`, { method: 'POST', body }),
    onSuccess: async (r) => { setAccount(r); await refresh(); },
  });
  const invite = useMutation({
    mutationFn: (body: object) => api<{ inviteUrl: string }>(`${base}/invites`, { method: 'POST', body }),
    onSuccess: (r) => setLink(r.inviteUrl),
  });
  const change = useMutation({
    mutationFn: ({ userId, next }: { userId: string; next: Role | null }) =>
      api(`${base}/members/${userId}`, next ? { method: 'PATCH', body: { role: next } } : { method: 'DELETE' }),
    onSuccess: async (_, { userId, next }) => {
      if (userId === me?.id && !next) {
        await client.invalidateQueries({ queryKey: ['workspaces'] });
        return router.replace('/');
      }
      await refresh();
    },
    onError: (e) => toast(errorText(e)),
  });

  function createAccount(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setAccount(null);
    create.mutate({ name: data.get('name'), email: `${String(data.get('user')).trim()}@${domain}`, role: data.get('role') }, { onSuccess: () => form.reset() });
  }
  const copy = (text: string, done: string) => navigator.clipboard.writeText(text).then(() => toast(done), () => toast('Could not copy'));
  const roleOptions = <><option value="member">Member</option><option value="admin">Admin</option><option value="viewer">Viewer</option></>;

  return (
    <Shell workspaceId={workspaceId} title={<PageTitle sub={domain ? `@${domain}` : undefined}>Team</PageTitle>}
      actions={<Link className="btn btn-primary" href={`/w/${workspaceId}`}><span>Open tracker</span><Icon name="chevronRight" /></Link>}>
      <div className="mx-auto max-w-2xl space-y-8 pb-6">
        {welcome && (
          <div className="animate-rise rounded-2xl border border-accent/30 bg-accent/8 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold"><Icon name="spark" className="text-accent" />Your workspace is ready</p>
            <p className="mt-1 text-[13px] text-muted">Add the people you work with, then open the tracker and write your first ticket.</p>
          </div>
        )}

        {canManage && (
          <section className="space-y-3">
            <div className="flex items-end justify-between gap-3">
              <div><h2 className="text-sm font-semibold">Company directory</h2><p className="text-xs text-muted">{domain ? `Everyone with an @${domain} account who isn’t here yet.` : 'Available when you sign in with a company email address.'}</p></div>
              {outside.length > 1 && <button type="button" className="btn btn-sm" disabled={add.isPending} onClick={() => add.mutate(outside.map((p) => p.userId))}>Add all</button>}
            </div>
            {directory.isLoading && <Skeleton />}
            <ErrorNote>{directory.error && errorText(directory.error)}</ErrorNote>
            {domain && directory.data && !outside.length && <p className="card px-4 py-5 text-center text-[13px] text-muted">Everyone at @{domain} is already in this workspace.</p>}
            {outside.length > 0 && (
              <ul className="card divide-y divide-line">
                {outside.map((p) => (
                  <li key={p.userId} className="flex animate-rise items-center gap-3 p-3">
                    <Avatar name={p.name} size="lg" />
                    <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-semibold">{p.name}</p><p className="truncate text-xs text-muted">{p.email}</p></div>
                    <button type="button" className="btn btn-primary btn-sm" disabled={add.isPending} onClick={() => add.mutate([p.userId])}><Icon name="plus" size={14} />Add</button>
                  </li>
                ))}
              </ul>
            )}
            {domain && (
              <form className="card space-y-3 p-4" onSubmit={createAccount}>
                <h3 className="text-[13px] font-semibold">Create a new account</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input name="name" className="field" aria-label="Full name" placeholder="Full name" maxLength={80} required />
                  <div className="flex min-w-0 items-center rounded-lg border border-line bg-raised pr-3 focus-within:border-accent">
                    <input name="user" className="field min-w-0 flex-1 border-0 shadow-none focus:ring-0" aria-label="Username" placeholder="username" pattern="[A-Za-z0-9._+\-]+" autoCapitalize="none" required />
                    <span className="max-w-[55%] truncate text-[13px] text-muted">@{domain}</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <select name="role" className="field w-auto" aria-label="Role" defaultValue="member">{roleOptions}</select>
                  <button className="btn btn-primary flex-1" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create and add'}</button>
                </div>
                <ErrorNote>{create.error && errorText(create.error)}</ErrorNote>
                {account && (
                  <div className="animate-rise rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-[13px]">
                    <p className="font-semibold">Account created. This password is shown only once.</p>
                    <p className="mt-1 break-all font-mono text-xs">{account.email} · {account.password}</p>
                    <button type="button" className="btn btn-sm mt-2" onClick={() => void copy(`${account.email} ${account.password}`, 'Sign-in details copied')}><Icon name="copy" size={14} />Copy details</button>
                  </div>
                )}
              </form>
            )}
          </section>
        )}

        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Members {members.data && <span className="font-normal text-muted">· {members.data.length}</span>}</h2>
          {members.isLoading && <Loading />}
          <ErrorNote>{members.error && errorText(members.error)}</ErrorNote>
          <ul className="card divide-y divide-line">
            {members.data?.map((m) => {
              const self = m.userId === me?.id;
              const editable = canManage && m.role !== 'owner' && !self;
              return (
                <li key={m.userId} className="flex flex-wrap items-center gap-3 p-3">
                  <Avatar name={m.name} size="lg" />
                  <div className="min-w-36 flex-1"><p className="truncate text-[13px] font-semibold">{m.name}{self && <span className="font-normal text-muted"> · you</span>}</p><p className="truncate text-xs text-muted">{m.email}</p></div>
                  {editable ? (
                    <select className="field w-auto capitalize" aria-label={`Role for ${m.name}`} value={m.role} disabled={change.isPending}
                      onChange={(e) => {
                        const next = e.target.value as Role;
                        if (next === 'owner' && !confirm(`Make ${m.name} the owner? You will become an admin.`)) return;
                        change.mutate({ userId: m.userId, next });
                      }}>
                      {ROLES.filter((r) => r !== 'owner' || role === 'owner').map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  ) : <span className="rounded-full bg-sunken px-2.5 py-1 text-[11px] font-semibold capitalize text-muted">{m.role}</span>}
                  {(editable || (self && m.role !== 'owner')) && (
                    <button type="button" className="btn btn-danger btn-sm" disabled={change.isPending} onClick={() => confirm(self ? 'Leave this workspace?' : `Remove ${m.name}?`) && change.mutate({ userId: m.userId, next: null })}>{self ? 'Leave' : 'Remove'}</button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {canManage && (
          <section className="space-y-3">
            <div><h2 className="text-sm font-semibold">Invite by link</h2><p className="text-xs text-muted">For clients and anyone outside your company domain.</p></div>
            <form className="card grid gap-2 p-3 sm:grid-cols-[1fr_8rem_auto]" onSubmit={(e) => { e.preventDefault(); setLink(''); invite.mutate(Object.fromEntries(new FormData(e.currentTarget))); }}>
              <input name="email" type="email" className="field" aria-label="Email to invite" placeholder="name@company.com" required />
              <select name="role" className="field" aria-label="Role" defaultValue="member">{roleOptions}</select>
              <button className="btn" disabled={invite.isPending}><Icon name="link" />{invite.isPending ? 'Creating…' : 'Create link'}</button>
            </form>
            <ErrorNote>{invite.error && errorText(invite.error)}</ErrorNote>
            {link && (
              <div className="card animate-rise space-y-2 p-3">
                <p className="text-xs text-muted">Send this link to them. It expires in 7 days and works only for that email address.</p>
                <div className="flex gap-2">
                  <input className="field min-w-0 font-mono text-xs" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
                  <button type="button" className="btn" onClick={() => void copy(link, 'Link copied')}><Icon name="copy" />Copy</button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </Shell>
  );
}
