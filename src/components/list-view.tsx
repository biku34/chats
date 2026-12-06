'use client';
import { useState } from 'react';
import { PRIORITIES, type MemberDto, type StatusDto, type TaskDto } from '@/shared';
import { when } from '@/lib/format';
import { Deadline } from './ticket-stream';
import { Empty, PriorityBadge, StatusIcon } from './ui';

type Column = 'key' | 'title' | 'priority' | 'status' | 'assignee' | 'due' | 'updated';
const HEADINGS: [Column, string][] = [['key', 'Key'], ['title', 'Title'], ['priority', 'Priority'], ['status', 'Status'], ['assignee', 'Assignee'], ['due', 'Deadline'], ['updated', 'Updated']];

export function ListView({ tasks, statuses, members, onOpen }: { tasks: TaskDto[]; statuses: StatusDto[]; members: MemberDto[]; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<{ column: Column; direction: 1 | -1 }>({ column: 'updated', direction: -1 });
  const names = (t: TaskDto) => t.assignees.map((id) => members.find((m) => m.userId === id)?.name ?? '?').join(', ');
  const statusOf = (t: TaskDto) => statuses.find((s) => s.id === t.status);
  const value: Record<Column, (t: TaskDto) => string | number> = {
    key: (t) => Number(t.key.split('-')[1]),
    title: (t) => t.title.toLowerCase(),
    priority: (t) => PRIORITIES.indexOf(t.priority),
    status: (t) => statusOf(t)?.order ?? 0,
    assignee: (t) => names(t).toLowerCase() || '~',
    due: (t) => t.dueDate ?? '~',
    updated: (t) => t.updatedAt,
  };
  const rows = [...tasks].sort((a, b) => {
    const x = value[sort.column](a);
    const y = value[sort.column](b);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.direction;
  });
  if (!rows.length) return <Empty icon="filter" title="No tickets match">Try clearing a filter or searching for something else.</Empty>;
  return (
    <>
      {/* Phones read cards; wider screens get the sortable table. */}
      <ul className="space-y-2 md:hidden">
        {rows.map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => onOpen(t.id)} className="card w-full space-y-2 p-3 text-left active:scale-[0.99]">
              <span className="flex items-center gap-2"><StatusIcon status={t.status} /><span className="font-mono text-[11px] font-semibold text-muted">{t.key}</span><span className="ml-auto"><PriorityBadge priority={t.priority} /></span></span>
              <span className="block break-words text-sm font-semibold">{t.title}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted">{statusOf(t)?.name}{names(t) && <span>· {names(t)}</span>}<Deadline task={t} /></span>
            </button>
          </li>
        ))}
      </ul>
      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full min-w-[46rem] text-left text-[13px]">
          <thead className="border-b border-line bg-sunken/50">
            <tr>
              {HEADINGS.map(([column, label]) => (
                <th key={column} className="px-3 py-2.5" aria-sort={sort.column === column ? (sort.direction === 1 ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="text-xs font-semibold text-muted hover:text-fg" onClick={() => setSort({ column, direction: sort.column === column ? (-sort.direction as 1 | -1) : 1 })}>
                    {label} {sort.column === column && (sort.direction === 1 ? '↑' : '↓')}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} onClick={() => onOpen(t.id)} className="cursor-pointer border-b border-line transition-colors last:border-0 hover:bg-sunken/70">
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted">{t.key}</td>
                <td className="px-3 py-2.5"><button type="button" className="text-left font-semibold hover:text-accent">{t.title}</button></td>
                <td className="px-3 py-2.5"><PriorityBadge priority={t.priority} /></td>
                <td className="whitespace-nowrap px-3 py-2.5"><span className="inline-flex items-center gap-1.5"><StatusIcon status={t.status} />{statusOf(t)?.name ?? t.status}</span></td>
                <td className="px-3 py-2.5">{names(t) || <span className="text-faint">—</span>}</td>
                <td className="whitespace-nowrap px-3 py-2.5">{t.dueDate ? <Deadline task={t} /> : <span className="text-faint">—</span>}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted">{when(t.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
