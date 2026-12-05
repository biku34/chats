'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PRIORITIES, PRIORITY_LABELS, type StatsDto } from '@/shared';
import { Shell } from '@/components/shell';
import { ErrorNote, Loading } from '@/components/ui';
import { activityText } from '@/lib/activity';
import { api, errorText } from '@/lib/api';
import { day, when } from '@/lib/format';
import { useProject } from '@/lib/queries';

function Counts({ title, total, rows }: { title: string; total: number; rows: [string, number][] }) {
  return (
    <section className="card space-y-2 p-3">
      <h2 className="font-semibold">{title}</h2>
      {rows.map(([name, n]) => (
        <div key={name} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-2 text-sm">
          <span>{name}</span>
          <span className="h-2 rounded bg-sunken" aria-hidden="true"><span className="block h-2 rounded bg-accent" style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></span>
          <span className="text-right tabular-nums">{n}</span>
        </div>
      ))}
    </section>
  );
}

export default function Dashboard() {
  const { projectId } = useParams<{ projectId: string }>()!;
  const project = useProject(projectId).data?.project;
  const stats = useQuery({ queryKey: ['stats', projectId], staleTime: 0, queryFn: () => api<{ stats: StatsDto }>(`/projects/${projectId}/stats`).then((r) => r.stats) });
  const s = stats.data;
  return (
    <Shell workspaceId={project?.workspaceId}>
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">{project?.name} dashboard</h1>
          <Link className="btn" href={`/p/${projectId}`}>Back to board</Link>
        </div>
        <ErrorNote>{stats.error && errorText(stats.error)}</ErrorNote>
        {stats.isLoading && <Loading />}
        {s && project && (
          <div className="grid gap-4 md:grid-cols-2">
            <Counts title={`By status (${s.total})`} total={s.total} rows={project.statuses.map((st) => [st.name, s.byStatus[st.id] ?? 0])} />
            <Counts title="By priority" total={s.total} rows={PRIORITIES.map((p) => [PRIORITY_LABELS[p], s.byPriority[p]])} />
            <section className="card p-3">
              <h2 className="mb-2 font-semibold">Overdue</h2>
              {!s.overdue.length && <p className="text-sm text-muted">Nothing overdue.</p>}
              <ul className="space-y-1 text-sm">{s.overdue.map((t) => <li key={t.id}><Link className="hover:underline" href={`/t/${t.id}`}><b>{t.key}</b> {t.title}</Link> <span className="text-muted">· {day(t.dueDate!)}</span></li>)}</ul>
            </section>
            <section className="card p-3">
              <h2 className="mb-2 font-semibold">Recent activity</h2>
              {!s.recent.length && <p className="text-sm text-muted">No activity yet.</p>}
              <ul className="space-y-1 text-sm">{s.recent.map((a) => <li key={a.id}><Link className="hover:underline" href={`/t/${a.taskId}`}><b>{a.taskKey}</b></Link> {a.actorName} {activityText(a)} <span className="text-muted">· {when(a.createdAt)}</span></li>)}</ul>
            </section>
          </div>
        )}
      </div>
    </Shell>
  );
}
