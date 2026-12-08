export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';

export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Due dates are calendar days, stored as the end of that day in the picker's time zone. */
export const toDateInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
export const fromDateInput = (value: string) => (value ? new Date(`${value}T23:59:59`).toISOString() : null);

export const isOverdue = (t: { dueDate: string | null; status: string }) =>
  Boolean(t.dueDate) && t.status !== 'done' && new Date(t.dueDate!).getTime() < Date.now();

/**
 * How late finished work was handed in, or null when it was on time (or has no deadline).
 * Older tasks without a recorded finish time fall back to their last update.
 */
export function lateness(t: { dueDate: string | null; status: string; doneAt: string | null; completion: { at: string } | null; updatedAt: string }) {
  if (t.status !== 'done' || !t.dueDate) return null;
  const finished = new Date(t.doneAt ?? t.completion?.at ?? t.updatedAt).getTime();
  const late = finished - new Date(t.dueDate).getTime();
  if (late <= 0) return null;
  const hours = Math.ceil(late / 3_600_000);
  const days = Math.floor(hours / 24);
  return days ? `${days} day${days > 1 ? 's' : ''} late` : `${hours} h late`;
}

export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export const parseLabels = (value: string) =>
  [...new Set(value.split(',').map((s) => s.trim().slice(0, 30)).filter(Boolean))].slice(0, 20);

/** Whole calendar days from today; negative means past. */
export const daysUntil = (iso: string) => {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((midnight(new Date(iso)) - midnight(new Date())) / 86_400_000);
};

export const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export const dayHeading = (iso: string) => {
  const n = daysUntil(iso);
  if (n === 0) return 'Today';
  if (n === -1) return 'Yesterday';
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};

/** A ticket prefix from a name: letters first, at least two characters. */
export const suggestKey = (name: string) => {
  const key = name.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^[0-9]+/, '').slice(0, 3);
  return key.length >= 2 ? key : 'SAM';
};
