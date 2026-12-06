'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { WorkspaceDto } from '@/shared';
import { Icon, Logo } from '@/components/icons';
import { Shell } from '@/components/shell';
import { Avatar, ErrorNote, Loading } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { suggestKey } from '@/lib/format';
import { useMe, useWorkspaces } from '@/lib/queries';

export default function Home() {
  const me = useMe().data;
  const workspaces = useWorkspaces();
  const client = useQueryClient();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  useEffect(() => setAdding(new URLSearchParams(window.location.search).has('new')), []);
  const create = useMutation({
    mutationFn: async (name: string) => {
      const { workspace } = await api<{ workspace: WorkspaceDto }>('/workspaces', { method: 'POST', body: { name } });
      // Every workspace starts with a tracker, so there is somewhere to write the first ticket.
      await api(`/workspaces/${workspace.id}/projects`, { method: 'POST', body: { name: 'General', key: suggestKey(name) } });
      return workspace;
    },
    onSuccess: async (workspace) => {
      await client.invalidateQueries({ queryKey: ['workspaces'] });
      router.push(`/w/${workspace.id}/people?welcome=1`);
    },
  });
  const list = workspaces.data ?? [];
  const first = workspaces.isSuccess && !list.length;
  const form = first || adding;
  // With one workspace there is nothing to choose: go to its dashboard.
  const only = list.length === 1 ? list[0]!.id : null;
  useEffect(() => { if (only && !new URLSearchParams(window.location.search).has('new')) router.replace(`/w/${only}`); }, [only]);

  return (
    <Shell>
      <div className="mx-auto max-w-lg animate-rise space-y-6">
        <div className="flex flex-col items-center text-center">
          {first && <Logo size={56} />}
          <h1 className="mt-3 text-2xl font-bold tracking-tight">{first ? `Welcome${me ? `, ${me.name.split(' ')[0]}` : ''}` : 'Your workspaces'}</h1>
          <p className="mt-1 text-sm text-muted">{first ? 'Create a workspace for your company, then add your team.' : 'Pick up where you left off.'}</p>
        </div>
        {workspaces.isLoading && <Loading />}
        <ErrorNote>{workspaces.error && errorText(workspaces.error)}</ErrorNote>
        {list.length > 0 && (
          <ul className="space-y-2">
            {list.map((w) => (
              <li key={w.id}>
                <Link href={`/w/${w.id}`} className="card group flex items-center gap-3 p-3.5 hover:border-accent/50 hover:shadow-lift active:scale-[0.99]">
                  <Avatar name={w.name} size="lg" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{w.name}</span><span className="text-xs capitalize text-muted">{w.role}</span></span>
                  <Icon name="chevronRight" className="text-faint transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {workspaces.isSuccess && (form ? (
          <form className="card animate-rise space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(String(new FormData(e.currentTarget).get('name'))); }}>
            <label className="block"><span className="label">Workspace name</span><input name="name" autoFocus className="field" placeholder="Acme Studio" maxLength={80} required /></label>
            <ErrorNote>{create.error && errorText(create.error)}</ErrorNote>
            <button className="btn btn-primary w-full" disabled={create.isPending}>{create.isPending ? 'Setting up…' : 'Create workspace'}</button>
          </form>
        ) : (
          <button type="button" className="btn w-full border-dashed" onClick={() => setAdding(true)}><Icon name="plus" />Create workspace</button>
        ))}
      </div>
    </Shell>
  );
}
