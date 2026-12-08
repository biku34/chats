import type { TaskDto } from '@/shared';
import { isOverdue } from '@/lib/format';
import { deadlineLabel } from './date-picker';
import { Icon } from './icons';

/** The deadline of open work, in red once it has passed. */
export function Deadline({ task }: { task: TaskDto }) {
  if (!task.dueDate) return null;
  const late = isOverdue(task);
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${late ? 'bg-red-500/10 text-red-600 dark:text-red-400' : 'bg-sunken text-muted'}`}>
      <Icon name={late ? 'alert' : 'calendar'} size={12} />{late ? 'Overdue · ' : 'Due '}{deadlineLabel(task.dueDate)}
    </span>
  );
}
