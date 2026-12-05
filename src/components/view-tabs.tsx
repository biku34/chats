import Link from 'next/link';
import { Icon, type IconName } from './icons';

export type View = 'chat' | 'board' | 'list' | 'insights';
const TABS: [View, string, IconName][] = [['chat', 'Chat', 'chat'], ['board', 'Board', 'board'], ['list', 'List', 'list'], ['insights', 'Insights', 'chart']];

export function ViewTabs({ projectId, view, onView }: { projectId: string; view: View; onView?: (v: View) => void }) {
  return (
    <nav aria-label="View" className="flex w-full max-w-md gap-0.5 rounded-lg bg-sunken p-0.5">
      {TABS.map(([id, label, icon]) => {
        const className = `inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold pointer-coarse:h-10 ${view === id ? 'bg-raised text-fg shadow-soft' : 'text-muted hover:text-fg'}`;
        const body = <><Icon name={icon} size={14} />{label}</>;
        if (id === 'insights') return <Link key={id} href={`/p/${projectId}/dashboard`} aria-current={view === id ? 'page' : undefined} className={className}>{body}</Link>;
        if (!onView) return <Link key={id} href={`/p/${projectId}?view=${id}`} className={className}>{body}</Link>;
        return <button key={id} type="button" aria-pressed={view === id} onClick={() => onView(id)} className={className}>{body}</button>;
      })}
    </nav>
  );
}
