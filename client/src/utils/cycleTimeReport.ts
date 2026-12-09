import type { JiraWorkItem } from '../types';
import { CYCLE_FAST_MAX_DAYS, CYCLE_SLOW_MIN_DAYS, getCycleTimeBand, median } from './prMergeMetrics';
import type { CycleTimeBand } from './prMergeMetrics';

export type CycleScope = 'all' | 'ongoing' | 'completed';
export type CycleLevel = 'poor' | 'watch' | 'good';

export interface CycleTicket {
  item: JiraWorkItem;
  days: number;
  ongoing: boolean;
  band: CycleTimeBand;
  /** Days beyond the "slow" threshold (0 when within it). */
  excessDays: number;
}

export interface AssigneeCycleRow {
  assignee: string;
  tickets: CycleTicket[];
  count: number;
  ongoingCount: number;
  avgDays: number;
  medianDays: number;
  maxDays: number;
  fast: number;
  medium: number;
  slow: number;
  slowPct: number;
  excessDays: number;
  level: CycleLevel;
}

const DONE_STATUSES = new Set(['done', 'closed', 'resolved', 'complete', 'completed']);
const ACTIVE_STATUSES = new Set(['in progress', 'in-progress', 'in review', 'code review']);

export const statusKey = (status: string | null | undefined) => (status ?? '').trim().toLowerCase();

/** Statuses counted unless the user picks their own: finished tickets, and tickets being worked on or reviewed. */
export function isDefaultCycleStatus(status: string): boolean {
  const key = statusKey(status);
  return DONE_STATUSES.has(key) || ACTIVE_STATUSES.has(key);
}

const DAY_MS = 86400000;

/**
 * Tickets that can be measured: those whose status is in `statuses` (default: Done-like, In Progress, In Review/Code Review)
 * and that have a start (In Progress) date.
 * A selected status counts as completed when it is Done-like, or is not an active status and the ticket has a resolution
 * date (e.g. Released); the clock then stops at that date. Otherwise it is open and runs to now.
 */
export function collectCycleTickets(items: JiraWorkItem[], now = new Date(), statuses: Set<string> | null = null): CycleTicket[] {
  const seen = new Set<string>();
  const tickets: CycleTicket[] = [];
  for (const item of items) {
    const dedupeKey = `${item._projectId ?? ''}:${item.key}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const status = statusKey(item.status);
    const start = Date.parse(item.cycleStartDate ?? item.inProgressDate ?? '');
    if (!Number.isFinite(start)) continue;

    if (statuses ? !statuses.has(status) : !isDefaultCycleStatus(status)) continue;
    // The clock stops when the ticket first reaches Acceptance Testing; tickets that never did fall back to resolution.
    const acceptedAt = item.acceptanceTestingDate ? Date.parse(item.acceptanceTestingDate) : NaN;
    const done = Number.isFinite(acceptedAt) || DONE_STATUSES.has(status) || (!ACTIVE_STATUSES.has(status) && !!item.resolutionDate);
    const end = Number.isFinite(acceptedAt) ? acceptedAt : done ? (item.resolutionDate ? Date.parse(item.resolutionDate) : NaN) : now.getTime();
    if (!Number.isFinite(end) || end < start) continue;

    const days = (end - start) / DAY_MS;
    tickets.push({ item, days, ongoing: !done, band: getCycleTimeBand(days)!, excessDays: Math.max(0, days - CYCLE_SLOW_MIN_DAYS) });
  }
  return tickets;
}

function levelFor(avgDays: number): CycleLevel {
  if (avgDays > CYCLE_SLOW_MIN_DAYS) return 'poor';
  if (avgDays > CYCLE_FAST_MAX_DAYS) return 'watch';
  return 'good';
}

const LEVEL_ORDER: Record<CycleLevel, number> = { poor: 0, watch: 1, good: 2 };

/**
 * `sinceDays` limits completed tickets to those resolved in the last N days (null = all history).
 * Tickets still open are always included, since they are the ones that are slow right now.
 */
export function buildCycleTimeReport(items: JiraWorkItem[], scope: CycleScope = 'all', now = new Date(), sinceDays: number | null = null, statuses: Set<string> | null = null) {
  const all = collectCycleTickets(items, now, statuses);
  const cutoff = sinceDays === null ? null : now.getTime() - sinceDays * DAY_MS;
  const tickets = all
    .filter(t => scope === 'all' || (scope === 'ongoing' ? t.ongoing : !t.ongoing))
    .filter(t => t.ongoing || cutoff === null || Date.parse(t.item.resolutionDate!) >= cutoff);

  const groups = new Map<string, { assignee: string; tickets: CycleTicket[] }>();
  for (const ticket of tickets) {
    const assignee = ticket.item.assignee?.trim() || 'Unassigned';
    const key = assignee.toLowerCase();
    if (!groups.has(key)) groups.set(key, { assignee, tickets: [] });
    groups.get(key)!.tickets.push(ticket);
  }

  const rows: AssigneeCycleRow[] = [...groups.values()].map(({ assignee, tickets: list }) => {
    const sorted = [...list].sort((a, b) => b.days - a.days || a.item.key.localeCompare(b.item.key, undefined, { numeric: true }));
    const days = sorted.map(t => t.days);
    const avgDays = days.reduce((s, v) => s + v, 0) / days.length;
    const slow = sorted.filter(t => t.band === 'slow').length;
    return {
      assignee,
      tickets: sorted,
      count: sorted.length,
      ongoingCount: sorted.filter(t => t.ongoing).length,
      avgDays,
      medianDays: median(days) ?? 0,
      maxDays: Math.max(...days),
      fast: sorted.filter(t => t.band === 'fast').length,
      medium: sorted.filter(t => t.band === 'medium').length,
      slow,
      slowPct: (slow / sorted.length) * 100,
      excessDays: sorted.reduce((s, t) => s + t.excessDays, 0),
      level: levelFor(avgDays),
    };
  }).sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || b.excessDays - a.excessDays || b.avgDays - a.avgDays || a.assignee.localeCompare(b.assignee));

  const allDays = tickets.map(t => t.days);
  return {
    rows,
    slowestTickets: [...tickets].sort((a, b) => b.days - a.days).slice(0, 10),
    summary: {
      tickets: tickets.length,
      people: rows.length,
      avgDays: allDays.length ? allDays.reduce((s, v) => s + v, 0) / allDays.length : null,
      medianDays: median(allDays),
      slowTickets: tickets.filter(t => t.band === 'slow').length,
      slowPct: tickets.length ? (tickets.filter(t => t.band === 'slow').length / tickets.length) * 100 : null,
      worst: rows[0] && rows[0].level !== 'good' ? rows[0] : null,
    },
    // Items that exist but cannot be measured (no In Progress date), so the report can say so.
    skipped: items.length - all.length,
  };
}

export function formatDays(days: number | null): string {
  if (days === null) return '—';
  return `${Math.round(days * 10) / 10}d`;
}
