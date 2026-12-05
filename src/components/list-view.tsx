'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PRIORITIES, type MemberDto, type StatusDto, type TaskDto } from '@/shared';
import { day, isOverdue, when } from '@/lib/format';
import { PriorityBadge } from './ui';

type Column = 'key' | 'title' | 'priority' | 'status' | 'assignee' | 'due' | 'updated';
const HEADINGS: [Column, string][] = [['key', 'Key'], ['title', 'Title'], ['priority', 'Priority'], ['status', 'Status'], ['assignee', 'Assignee'], ['due', 'Due'], ['updated', 'Updated']];

export function ListView({ tasks, statuses, members }: { tasks: TaskDto[]; statuses: StatusDto[]; members: MemberDto[] }) {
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
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[46rem] text-left text-sm">
        <thead className="border-b border-line">
          <tr>
            {HEADINGS.map(([column, label]) => (
              <th key={column} className="px-3 py-2" aria-sort={sort.column === column ? (sort.direction === 1 ? 'ascending' : 'descending') : 'none'}>
                <button className="font-semibold" onClick={() => setSort({ column, direction: sort.column === column ? (-sort.direction as 1 | -1) : 1 })}>
                  {label} {sort.column === column && (sort.direction === 1 ? '↑' : '↓')}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} className="border-b border-line last:border-0 hover:bg-sunken">
              <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{t.key}</td>
              <td className="px-3 py-2"><Link href={`/t/${t.id}`} className="font-medium hover:underline">{t.title}</Link></td>
              <td className="px-3 py-2"><PriorityBadge priority={t.priority} /></td>
              <td className="whitespace-nowrap px-3 py-2">{statusOf(t)?.name ?? t.status}</td>
              <td className="px-3 py-2">{names(t) || <span className="text-muted">—</span>}</td>
              <td className={`whitespace-nowrap px-3 py-2 ${isOverdue(t) ? 'font-semibold text-red-700 dark:text-red-400' : ''}`}>{t.dueDate ? `${isOverdue(t) ? '⚠ ' : ''}${day(t.dueDate)}` : '—'}</td>
              <td className="whitespace-nowrap px-3 py-2 text-muted">{when(t.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="p-4 text-sm text-muted">No tasks match.</p>}
    </div>
  );
}
