'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PRIORITIES, PRIORITY_LABELS, type StatsDto } from '@/shared';
import { Icon, type IconName } from '@/components/icons';
import { PageTitle, Shell } from '@/components/shell';
import { Avatar, ErrorNote, Loading, PriorityBadge, SEVERITY, StatusIcon } from '@/components/ui';
import { ViewTabs } from '@/components/view-tabs';
import { activityText } from '@/lib/activity';
import { api, errorText } from '@/lib/api';
import { day, when } from '@/lib/format';
import { useProject } from '@/lib/queries';

function Metric({ label, value, icon, tone }: { label: string; value: number; icon: IconName; tone: string }) {
  return (
    <div className="card animate-rise p-4">
      <span className={`mb-3 flex size-8 items-center justify-center rounded-lg bg-sunken ${tone}`}><Icon name={icon} /></span>
      <p className="text-2xl font-bold tabular-nums tracking-tight">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function Bar({ label, n, total, tone }: { label: React.ReactNode; n: number; total: number; tone: string }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr_2rem] items-center gap-2 text-[13px]">
      <span className="flex items-center gap-2">{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden="true"><span className={`block h-full rounded-full transition-[width] duration-700 ease-smooth ${tone}`} style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></span>
      <span className="text-right font-semibold tabular-nums">{n}</span>
    </div>
  );
}

export default function Insights() {
  const { projectId } = useParams<{ projectId: string }>()!;
  const project = useProject(projectId).data?.project;
  const stats = useQuery({ queryKey: ['stats', projectId], staleTime: 0, queryFn: () => api<{ stats: StatsDto }>(`/projects/${projectId}/stats`).then((r) => r.stats) });
  const s = stats.data;
  const done = s?.byStatus.done ?? 0;
  return (
    <Shell workspaceId={project?.workspaceId} projectId={projectId} title={project && <PageTitle sub="Insights">{project.name}</PageTitle>}
      tabs={<ViewTabs projectId={projectId} view="insights" />}>
      <div className="mx-auto max-w-4xl space-y-4">
        <ErrorNote>{stats.error && errorText(stats.error)}</ErrorNote>
        {stats.isLoading && <Loading />}
        {s && project && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Total tickets" value={s.total} icon="hash" tone="text-accent" />
              <Metric label="Open" value={s.total - done} icon="clock" tone="text-amber-500" />
              <Metric label="Completed" value={done} icon="check" tone="text-emerald-500" />
              <Metric label="Overdue" value={s.overdue.length} icon="alert" tone="text-red-500" />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <section className="card space-y-3 p-4">
                <h2 className="text-sm font-semibold">By status</h2>
                {project.statuses.map((st) => <Bar key={st.id} label={<><StatusIcon status={st.id} />{st.name}</>} n={s.byStatus[st.id] ?? 0} total={s.total} tone="bg-accent" />)}
              </section>
              <section className="card space-y-3 p-4">
                <h2 className="text-sm font-semibold">By severity</h2>
                {PRIORITIES.map((p) => <Bar key={p} label={PRIORITY_LABELS[p]} n={s.byPriority[p]} total={s.total} tone={SEVERITY[p].bar} />)}
              </section>
              <section className="card p-2">
                <h2 className="px-2 py-2 text-sm font-semibold">Overdue</h2>
                {!s.overdue.length && <p className="px-2 pb-3 text-[13px] text-muted">Nothing overdue.</p>}
                <ul>{s.overdue.map((t) => (
                  <li key={t.id}><Link className="menu-item" href={`/t/${t.id}`}><PriorityBadge priority={t.priority} /><span className="min-w-0 flex-1 truncate">{t.title}</span><span className="text-xs text-red-600 dark:text-red-400">{day(t.dueDate!)}</span></Link></li>
                ))}</ul>
              </section>
              <section className="card p-2">
                <h2 className="px-2 py-2 text-sm font-semibold">Recent activity</h2>
                {!s.recent.length && <p className="px-2 pb-3 text-[13px] text-muted">No activity yet.</p>}
                <ul>{s.recent.map((a) => (
                  <li key={a.id}><Link className="menu-item items-start" href={`/t/${a.taskId}`}><Avatar name={a.actorName} size="sm" /><span className="min-w-0 flex-1"><b className="font-semibold">{a.actorName}</b> {activityText(a)}<span className="block text-xs text-muted">{a.taskKey} · {when(a.createdAt)}</span></span></Link></li>
                ))}</ul>
              </section>
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}
