// Cycle time of a ticket runs from the first time it goes In Progress / In Progress Dev
// until the first time it then goes to Acceptance Testing.

export const CYCLE_START_STATUSES = new Set(['in progress', 'in-progress', 'in progress dev', 'in-progress dev', 'in progress - dev']);
export const CYCLE_END_STATUSES = new Set(['acceptance testing']);

type History = { created?: unknown; items?: unknown };

export function computeCycleWindow(histories: Array<Record<string, unknown>> | undefined): { start: string | null; end: string | null } {
  const events: Array<{ time: number; created: string; status: string }> = [];
  for (const history of (histories || []) as History[]) {
    const created = history.created as string;
    const time = Date.parse(created);
    if (!Number.isFinite(time)) continue;
    for (const item of (history.items as Array<Record<string, unknown>>) || []) {
      if (item.field !== 'status') continue;
      events.push({ time, created, status: String(item['toString'] || '').trim().toLowerCase() });
    }
  }
  events.sort((a, b) => a.time - b.time);
  const start = events.find(e => CYCLE_START_STATUSES.has(e.status));
  if (!start) return { start: null, end: null };
  const end = events.find(e => e.time >= start.time && CYCLE_END_STATUSES.has(e.status));
  return { start: start.created, end: end ? end.created : null };
}
