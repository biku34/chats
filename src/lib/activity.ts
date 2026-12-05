import type { ActivityDto } from '@/shared';
import { day } from './format';

export function activityText({ action, from, to }: ActivityDto) {
  switch (action) {
    case 'created': return 'created the task';
    case 'deleted': return 'deleted the task';
    case 'archived': return 'archived the task';
    case 'restored': return 'restored the task';
    case 'status': return `moved it from ${from} to ${to}`;
    case 'priority': return `changed priority from ${from} to ${to}`;
    case 'title': return `renamed it to “${to}”`;
    case 'dueDate': return to ? `set the due date to ${day(to)}` : 'removed the due date';
    case 'labels': return `changed labels to ${to || 'none'}`;
    case 'voiceNote': return 'changed the voice note';
    default: return `changed the ${action}`;
  }
}
