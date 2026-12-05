'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import type { ProjectDto } from '@/shared';
import { PageTitle, Shell } from '@/components/shell';
import { Empty, ErrorNote, Loading } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { suggestKey } from '@/lib/format';
import { useProjects, useWorkspaces } from '@/lib/queries';

export default function WorkspacePage() {
  return <Suspense fallback={<Loading />}><Home /></Suspense>;
}

/** Goes straight to the first tracker; shows the form for adding one with ?new=1 or when there is none. */
function Home() {
  const { workspaceId } = useParams<{ workspaceId: string }>()!;
  const adding = useSearchParams()!.has('new');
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
      setName(''); setKey(''); setKeyEdited(false);
      router.push(`/p/${project.id}`);
    },
  });
  const first = projects.data?.find((p) => !p.archived);
  useEffect(() => { if (first && !adding) router.replace(`/p/${first.id}`); }, [first?.id, adding]);

  return (
    <Shell workspaceId={workspaceId} title={<PageTitle>{adding ? 'New tracker' : 'Trackers'}</PageTitle>}>
      {projects.error && <ErrorNote>{errorText(projects.error)}</ErrorNote>}
      {(projects.isLoading || (first && !adding)) && <Loading />}
      {projects.data && (adding || !first) && (
        <div className="mx-auto max-w-md">
          <Empty icon="hash" title={first ? 'Add a tracker' : 'Create your first tracker'}>
            {canManage ? 'A tracker is a shared chat where every task becomes a ticket.' : 'Ask a workspace admin to create a tracker.'}
          </Empty>
          {canManage && (
            <form className="card animate-rise space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
              <label className="block"><span className="label">Name</span><input className="field" placeholder="Website launch" maxLength={80} required value={name}
                onChange={(e) => { setName(e.target.value); if (!keyEdited) setKey(suggestKey(e.target.value)); }} /></label>
              <label className="block"><span className="label">Ticket prefix</span><input className="field font-mono uppercase" placeholder="WEB" maxLength={10} required value={key}
                onChange={(e) => { setKeyEdited(true); setKey(e.target.value.toUpperCase()); }} /></label>
              <ErrorNote>{create.error && errorText(create.error)}</ErrorNote>
              <button className="btn btn-primary w-full" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create tracker'}</button>
            </form>
          )}
        </div>
      )}
    </Shell>
  );
}
