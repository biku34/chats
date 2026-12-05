'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ProjectDto } from '@/shared';
import { Shell } from '@/components/shell';
import { ErrorNote, Loading } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useProjects, useWorkspaces } from '@/lib/queries';

const suggestKey = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^[0-9]+/, '').slice(0, 3);

export default function WorkspacePage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()!;
  const projects = useProjects(workspaceId);
  const role = useWorkspaces().data?.find((w) => w.id === workspaceId)?.role;
  const canManage = role === 'owner' || role === 'admin';
  const client = useQueryClient();
  const router = useRouter();
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);
  const create = useMutation({
    mutationFn: () => api<{ project: ProjectDto }>(`/workspaces/${workspaceId}/projects`, { method: 'POST', body: { name, key } }),
    onSuccess: async ({ project }) => {
      await client.invalidateQueries({ queryKey: ['projects', workspaceId] });
      router.push(`/p/${project.id}`);
    },
  });

  return (
    <Shell workspaceId={workspaceId}>
      <div className="mx-auto max-w-xl space-y-4">
        <h1 className="text-xl font-semibold">Projects</h1>
        {projects.isLoading && <Loading />}
        <ErrorNote>{projects.error && errorText(projects.error)}</ErrorNote>
        {projects.data?.length === 0 && <p className="text-sm text-muted">No projects yet.{canManage ? ' Create the first one below.' : ' Ask an admin to create one.'}</p>}
        <ul className="space-y-2">
          {projects.data?.filter((p) => !p.archived).map((p) => (
            <li key={p.id}>
              <Link href={`/p/${p.id}`} className="card flex items-center gap-3 p-3 hover:bg-sunken">
                <span className="rounded bg-sunken px-2 py-0.5 font-mono text-xs">{p.key}</span>
                <span className="font-medium">{p.name}</span>
              </Link>
            </li>
          ))}
        </ul>
        {canManage && (
          <form className="card grid gap-2 p-3 sm:grid-cols-[1fr_7rem_auto]" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <input className="field" aria-label="Project name" placeholder="Project name" maxLength={80} required value={name}
              onChange={(e) => { setName(e.target.value); if (!keyEdited) setKey(suggestKey(e.target.value)); }} />
            <input className="field font-mono uppercase" aria-label="Project key" placeholder="KEY" maxLength={10} required value={key}
              onChange={(e) => { setKeyEdited(true); setKey(e.target.value.toUpperCase()); }} />
            <button className="btn btn-primary" disabled={create.isPending}>Create project</button>
          </form>
        )}
        <ErrorNote>{create.error && errorText(create.error)}</ErrorNote>
      </div>
    </Shell>
  );
}
