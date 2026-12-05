'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ROLES, type Role } from '@/shared';
import { useToast } from '@/components/providers';
import { Shell } from '@/components/shell';
import { Avatar, ErrorNote, Loading } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useMe, useMembers, useWorkspaces } from '@/lib/queries';

export default function Settings() {
  const { workspaceId } = useParams<{ workspaceId: string }>()!;
  const me = useMe().data;
  const members = useMembers(workspaceId);
  const role = useWorkspaces().data?.find((w) => w.id === workspaceId)?.role;
  const canManage = role === 'owner' || role === 'admin';
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [link, setLink] = useState('');
  const base = `/workspaces/${workspaceId}`;

  const invite = useMutation({
    mutationFn: (body: unknown) => api<{ inviteUrl: string }>(`${base}/invites`, { method: 'POST', body }),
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
      await client.invalidateQueries({ queryKey: ['members', workspaceId] });
      await client.invalidateQueries({ queryKey: ['workspaces'] });
    },
    onError: (e) => toast(errorText(e)),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLink('');
    invite.mutate(Object.fromEntries(new FormData(e.currentTarget)));
  }

  return (
    <Shell workspaceId={workspaceId}>
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-xl font-semibold">Members</h1>
        {members.isLoading && <Loading />}
        <ul className="card divide-y divide-line">
          {members.data?.map((m) => {
            const self = m.userId === me?.id;
            const editable = canManage && m.role !== 'owner' && !self;
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-2 p-3">
                <Avatar name={m.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{m.name}{self && ' (you)'}</p>
                  <p className="truncate text-xs text-muted">{m.email}</p>
                </div>
                {editable ? (
                  <select className="field w-auto" aria-label={`Role for ${m.name}`} value={m.role}
                    onChange={(e) => {
                      const next = e.target.value as Role;
                      if (next === 'owner' && !confirm(`Make ${m.name} the owner? You will become an admin.`)) return;
                      change.mutate({ userId: m.userId, next });
                    }}>
                    {ROLES.filter((r) => r !== 'owner' || role === 'owner').map((r) => <option key={r}>{r}</option>)}
                  </select>
                ) : <span className="text-xs capitalize text-muted">{m.role}</span>}
                {(editable || (self && m.role !== 'owner')) && (
                  <button className="btn btn-danger" onClick={() => confirm(self ? 'Leave this workspace?' : `Remove ${m.name}?`) && change.mutate({ userId: m.userId, next: null })}>
                    {self ? 'Leave' : 'Remove'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {canManage && (
          <form className="card grid gap-2 p-3 sm:grid-cols-[1fr_8rem_auto]" onSubmit={submit}>
            <input name="email" type="email" className="field" aria-label="Email to invite" placeholder="teammate@company.com" required />
            <select name="role" className="field" aria-label="Role" defaultValue="member"><option>admin</option><option>member</option><option>viewer</option></select>
            <button className="btn btn-primary" disabled={invite.isPending}>Create invite</button>
          </form>
        )}
        <ErrorNote>{invite.error && errorText(invite.error)}</ErrorNote>
        {link && (
          <div className="card space-y-2 p-3">
            <p className="text-sm">Send this link to your teammate. It expires in 7 days and works only for that email address.</p>
            <div className="flex gap-2">
              <input className="field font-mono text-xs" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
              <button className="btn" onClick={() => void navigator.clipboard.writeText(link).then(() => toast('Link copied'))}>Copy</button>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
