'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { WorkspaceDto } from '@/shared';
import { Shell } from '@/components/shell';
import { ErrorNote, Loading } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useWorkspaces } from '@/lib/queries';

export default function Home() {
  const workspaces = useWorkspaces();
  const client = useQueryClient();
  const router = useRouter();
  const create = useMutation({
    mutationFn: (name: string) => api<{ workspace: WorkspaceDto }>('/workspaces', { method: 'POST', body: { name } }),
    onSuccess: async ({ workspace }) => {
      await client.invalidateQueries({ queryKey: ['workspaces'] });
      router.push(`/w/${workspace.id}`);
    },
  });
  return (
    <Shell>
      <div className="mx-auto max-w-xl space-y-4">
        <h1 className="text-xl font-semibold">Your workspaces</h1>
        {workspaces.isLoading && <Loading />}
        {workspaces.data?.length === 0 && <p className="text-sm text-muted">Create a workspace for your team to get started.</p>}
        <ul className="space-y-2">
          {workspaces.data?.map((w) => (
            <li key={w.id}>
              <Link href={`/w/${w.id}`} className="card flex items-center justify-between p-3 hover:bg-sunken">
                <span className="font-medium">{w.name}</span>
                <span className="text-xs capitalize text-muted">{w.role}</span>
              </Link>
            </li>
          ))}
        </ul>
        <form className="card flex flex-col gap-2 p-3 sm:flex-row" onSubmit={(e) => { e.preventDefault(); create.mutate(String(new FormData(e.currentTarget).get('name'))); }}>
          <input name="name" className="field" aria-label="New workspace name" placeholder="New workspace name" maxLength={80} required />
          <button className="btn btn-primary shrink-0" disabled={create.isPending}>Create workspace</button>
        </form>
        <ErrorNote>{create.error && errorText(create.error)}</ErrorNote>
      </div>
    </Shell>
  );
}
