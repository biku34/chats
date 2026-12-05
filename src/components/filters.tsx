'use client';
import type { RefObject } from 'react';
import { PRIORITIES, PRIORITY_LABELS, type MemberDto, type StatusDto, type TaskDto } from '@/shared';

export const NO_FILTERS = { q: '', status: '', priority: '', assignee: '', reporter: '', label: '', due: '' };
export type Filters = typeof NO_FILTERS;

export function applyFilters(tasks: TaskDto[], f: Filters) {
  const q = f.q.trim().toLowerCase();
  const now = Date.now();
  return tasks.filter((t) => {
    const due = t.dueDate ? new Date(t.dueDate).getTime() : null;
    return (
      (!q || [t.key, t.title, t.description].some((s) => s.toLowerCase().includes(q))) &&
      (!f.status || t.status === f.status) &&
      (!f.priority || t.priority === f.priority) &&
      (!f.assignee || t.assignees.includes(f.assignee)) &&
      (!f.reporter || t.reporterId === f.reporter) &&
      (!f.label || t.labels.includes(f.label)) &&
      (!f.due || (f.due === 'none' ? due === null : f.due === 'overdue' ? due !== null && due < now && t.status !== 'done' : due !== null && due >= now && due < now + 7 * 86_400_000))
    );
  });
}

export function FilterBar({ value, onChange, statuses, members, labels, meId, searchRef }: {
  value: Filters; onChange: (next: Filters) => void; statuses: StatusDto[]; members: MemberDto[]; labels: string[]; meId: string;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  const select = (key: keyof Filters, all: string, options: [string, string][]) => (
    <select className="field w-auto" aria-label={all} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })}>
      <option value="">{all}</option>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
  const people: [string, string][] = members.map((m) => [m.userId, m.name]);
  const mine = value.assignee === meId;
  return (
    <div role="search" className="flex flex-wrap gap-2">
      <input ref={searchRef} type="search" className="field w-full sm:w-56" placeholder="Search tasks  ( / )" aria-label="Search tasks" value={value.q} onChange={(e) => onChange({ ...value, q: e.target.value })} />
      <button className={`btn ${mine ? 'btn-primary' : ''}`} aria-pressed={mine} onClick={() => onChange({ ...value, assignee: mine ? '' : meId })}>My tasks</button>
      {select('status', 'Any status', statuses.map((s) => [s.id, s.name]))}
      {select('priority', 'Any priority', PRIORITIES.map((p) => [p, PRIORITY_LABELS[p]]))}
      {select('assignee', 'Any assignee', people)}
      {select('reporter', 'Created by anyone', people)}
      {labels.length > 0 && select('label', 'Any label', labels.map((l) => [l, l]))}
      {select('due', 'Any due date', [['overdue', 'Overdue'], ['week', 'Due this week'], ['none', 'No due date']])}
      {Object.values(value).some(Boolean) && <button className="btn" onClick={() => onChange(NO_FILTERS)}>Clear</button>}
    </div>
  );
}
