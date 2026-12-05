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

export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export const parseLabels = (value: string) =>
  [...new Set(value.split(',').map((s) => s.trim().slice(0, 30)).filter(Boolean))].slice(0, 20);
