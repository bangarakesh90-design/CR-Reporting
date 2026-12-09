import type { PrDataRow } from '../api';

type MergeRecord = Pick<PrDataRow, 'repo' | 'prNumber' | 'state' | 'createdAt' | 'mergedAt'>;

export function getPrCycleTimeDays(pr: Pick<PrDataRow, 'createdAt' | 'mergedAt'>): number | null {
  if (!pr.mergedAt) return null;
  const created = Date.parse(pr.createdAt);
  const merged = Date.parse(pr.mergedAt);
  if (!Number.isFinite(created) || !Number.isFinite(merged) || merged < created) return null;
  return (merged - created) / 86400000;
}

export function formatPrCycleTime(pr: Pick<PrDataRow, 'createdAt' | 'mergedAt'>): string {
  return formatDurationDays(getPrCycleTimeDays(pr));
}

export function formatDurationDays(days: number | null): string {
  if (days === null) return '\u2014';
  if (days > 0 && days < 0.01) return '<0.01 days';
  const rounded = Math.round(days * 100) / 100;
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}

export function getPrReviewTimeDays(
  pr: Pick<PrDataRow, 'firstHumanReviewAt' | 'mergedAt' | 'closedAt' | 'state'>,
  now = new Date()
): number | null {
  if (!pr.firstHumanReviewAt) return null;
  const end = pr.mergedAt || pr.closedAt || (pr.state === 'open' || pr.state === 'draft' ? now.toISOString() : null);
  return getPrCycleTimeDays({ createdAt: pr.firstHumanReviewAt, mergedAt: end });
}

export function formatPrReviewTime(
  pr: Pick<PrDataRow, 'firstHumanReviewAt' | 'mergedAt' | 'closedAt' | 'state'>,
  now = new Date()
): string {
  return formatDurationDays(getPrReviewTimeDays(pr, now));
}

// The API already selects PRs with activity in the applied date range.
// Keep completed PRs from that same cohort, even if they merged later.
export function getCompletedPrCycleTimes<T extends MergeRecord>(prs: T[]): Array<{ pr: T; cycleTimeDays: number }> {
  const completed: Array<{ pr: T; cycleTimeDays: number }> = [];
  const seen = new Set<string>();
  for (const pr of prs) {
    if (!pr.mergedAt) continue;
    const cycleTimeDays = getPrCycleTimeDays(pr);
    const key = `${pr.repo.toLowerCase()}#${pr.prNumber}`;
    if (cycleTimeDays === null || seen.has(key)) continue;
    seen.add(key);
    completed.push({ pr, cycleTimeDays });
  }
  return completed.sort((a, b) => Date.parse(a.pr.mergedAt!) - Date.parse(b.pr.mergedAt!)
    || a.pr.repo.localeCompare(b.pr.repo) || a.pr.prNumber - b.pr.prNumber);
}

export function calculatePrMergeMetrics(prs: MergeRecord[]) {
  const durations = getCompletedPrCycleTimes(prs).map(row => row.cycleTimeDays).sort((a, b) => a - b);
  // Nearest rank: at least p% of this sample merged within this duration.
  const percentile = (p: number) => durations.length ? durations[Math.ceil(durations.length * p) - 1] : null;
  return { count: durations.length, p50: percentile(0.5), p85: percentile(0.85), p95: percentile(0.95) };
}

export function calculateAuthorCycleTimes<T extends MergeRecord & { raisedBy: string }>(prs: T[], authors: string[] = []) {
  const groups = new Map<string, { author: string; count: number; averageDays: number | null; longestPrs: Array<{ pr: T; cycleTimeDays: number }> }>();
  const groupFor = (name: string) => {
    const author = name.trim() || 'Unknown author';
    const key = author.toLowerCase();
    if (!groups.has(key)) groups.set(key, { author, count: 0, averageDays: null, longestPrs: [] });
    return groups.get(key)!;
  };
  for (const author of authors) groupFor(author);
  for (const pr of prs) groupFor(pr.raisedBy);
  for (const row of getCompletedPrCycleTimes(prs)) groupFor(row.pr.raisedBy).longestPrs.push(row);
  for (const group of groups.values()) {
    group.count = group.longestPrs.length;
    group.averageDays = group.count ? group.longestPrs.reduce((sum, row) => sum + row.cycleTimeDays, 0) / group.count : null;
    group.longestPrs.sort((a, b) => b.cycleTimeDays - a.cycleTimeDays
      || a.pr.repo.localeCompare(b.pr.repo) || a.pr.prNumber - b.pr.prNumber);
    group.longestPrs = group.longestPrs.slice(0, 3);
  }
  return [...groups.values()].sort((a, b) => a.author.localeCompare(b.author));
}

export function formatMergeDays(days: number): string {
  // Round up so a displayed "within" threshold never understates the duration.
  const rounded = Math.ceil(days * 10) / 10;
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}

// ---- KPI helpers -----------------------------------------------------------

const DAY_MS = 86400000;

type KpiRecord = Pick<PrDataRow, 'repo' | 'prNumber' | 'state' | 'createdAt' | 'updatedAt' | 'mergedAt' | 'closedAt'
  | 'firstReviewerCommentAt' | 'latestOwnerCommentAt' | 'firstHumanReviewAt' | 'commentCount' | 'approvalCount'>;

export type PrKpiFilter = 'merged' | 'unreviewed' | 'backlog' | 'stuck' | 'abandoned';

export const STUCK_AFTER_DAYS = 3;

function daysBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const a = Date.parse(start);
  const b = Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return (b - a) / DAY_MS;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function nearestRank(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * p) - 1];
}

function dedupePrs<T extends Pick<PrDataRow, 'repo' | 'prNumber'>>(prs: T[]): T[] {
  const seen = new Set<string>();
  return prs.filter(pr => {
    const key = `${pr.repo.toLowerCase()}#${pr.prNumber}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getTimeToFirstReviewDays(pr: Pick<PrDataRow, 'createdAt' | 'firstReviewerCommentAt'>): number | null {
  return daysBetween(pr.createdAt, pr.firstReviewerCommentAt);
}

export function getAuthorResponseDays(pr: Pick<PrDataRow, 'firstReviewerCommentAt' | 'latestOwnerCommentAt'>): number | null {
  return daysBetween(pr.firstReviewerCommentAt, pr.latestOwnerCommentAt);
}

// Merged without a single approval. Comments are ignored: one or more approvals means it was reviewed.
// approvalCount === null means the review data could not be loaded, so the PR is not flagged.
export function isUnreviewedMerge(pr: Pick<PrDataRow, 'state' | 'mergedAt' | 'approvalCount'>): boolean {
  return (pr.state === 'merged' || !!pr.mergedAt) && pr.approvalCount != null && pr.approvalCount === 0;
}

export function isBacklogPr(pr: Pick<PrDataRow, 'state'>): boolean {
  return pr.state === 'open' || pr.state === 'draft';
}

export function isAbandonedPr(pr: Pick<PrDataRow, 'state' | 'mergedAt'>): boolean {
  return pr.state === 'closed' && !pr.mergedAt;
}

// Open (non-draft) PR that has had no review, or no activity, for more than `days`.
export function isStuckPr(
  pr: Pick<PrDataRow, 'state' | 'createdAt' | 'updatedAt' | 'firstReviewerCommentAt' | 'firstHumanReviewAt'>,
  now = new Date(),
  days = STUCK_AFTER_DAYS
): boolean {
  if (pr.state !== 'open') return false;
  const nowIso = now.toISOString();
  const idle = daysBetween(pr.updatedAt, nowIso);
  const age = daysBetween(pr.createdAt, nowIso);
  const reviewed = !!(pr.firstReviewerCommentAt || pr.firstHumanReviewAt);
  return (idle !== null && idle > days) || (!reviewed && age !== null && age > days);
}

export function matchesKpiFilter(pr: KpiRecord, filter: PrKpiFilter, now = new Date()): boolean {
  if (filter === 'merged') return pr.state === 'merged';
  if (filter === 'unreviewed') return isUnreviewedMerge(pr);
  if (filter === 'backlog') return isBacklogPr(pr);
  if (filter === 'stuck') return isStuckPr(pr, now);
  return isAbandonedPr(pr);
}

export function calculatePrKpis(input: KpiRecord[], now = new Date()) {
  const prs = dedupePrs(input);
  const merged = prs.filter(pr => pr.state === 'merged');
  const abandoned = prs.filter(isAbandonedPr);
  const backlog = prs.filter(isBacklogPr);
  const cycle = merged.map(getPrCycleTimeDays).filter((v): v is number => v !== null);
  const firstReview = prs.map(getTimeToFirstReviewDays).filter((v): v is number => v !== null);
  const reviewDuration = merged.map(pr => getPrReviewTimeDays(pr, now)).filter((v): v is number => v !== null);
  const response = prs.map(getAuthorResponseDays).filter((v): v is number => v !== null);
  const comments = prs.map(pr => pr.commentCount).filter((v): v is number => typeof v === 'number');
  const reviewed = prs.filter(pr => pr.firstHumanReviewAt);
  const unreviewedMerges = merged.filter(isUnreviewedMerge);
  const backlogAges = backlog.map(pr => daysBetween(pr.createdAt, now.toISOString())).filter((v): v is number => v !== null);
  const finished = merged.length + abandoned.length;
  return {
    total: prs.length,
    merged: merged.length,
    abandoned: abandoned.length,
    backlog: backlog.length,
    stuck: prs.filter(pr => isStuckPr(pr, now)).length,
    oldestOpenDays: backlogAges.length ? Math.max(...backlogAges) : null,
    medianCycleDays: median(cycle),
    medianFirstReviewDays: median(firstReview),
    p85FirstReviewDays: nearestRank(firstReview, 0.85),
    medianReviewDurationDays: median(reviewDuration),
    medianAuthorResponseDays: median(response),
    avgComments: comments.length ? comments.reduce((s, v) => s + v, 0) / comments.length : null,
    reviewCoveragePct: prs.length ? (reviewed.length / prs.length) * 100 : null,
    mergeRatePct: finished ? (merged.length / finished) * 100 : null,
    unreviewedMerges: unreviewedMerges.length,
    unreviewedMergePct: merged.length ? (unreviewedMerges.length / merged.length) * 100 : null,
  };
}

export function calculateAuthorKpis<T extends KpiRecord & { raisedBy: string }>(prs: T[]) {
  const groups = new Map<string, { author: string; prs: T[] }>();
  for (const pr of dedupePrs(prs)) {
    const author = pr.raisedBy.trim() || 'Unknown author';
    const key = author.toLowerCase();
    if (!groups.has(key)) groups.set(key, { author, prs: [] });
    groups.get(key)!.prs.push(pr);
  }
  const result = new Map<string, {
    total: number; merged: number; medianCycleDays: number | null; medianFirstReviewDays: number | null;
    reviewsReceived: number; unreviewedMerges: number;
  }>();
  for (const [key, group] of groups) {
    const k = calculatePrKpis(group.prs);
    result.set(key, {
      total: k.total, merged: k.merged, medianCycleDays: k.medianCycleDays, medianFirstReviewDays: k.medianFirstReviewDays,
      reviewsReceived: group.prs.filter(pr => pr.firstHumanReviewAt).length,
      unreviewedMerges: k.unreviewedMerges,
    });
  }
  return result;
}

export function formatPct(value: number | null): string {
  return value === null ? '\u2014' : `${Math.round(value)}%`;
}

export function formatCount(value: number | null): string {
  return value === null ? '\u2014' : `${Math.round(value * 10) / 10}`;
}

// Previous period of equal length ending the day before `from`.
export function getPreviousRange(from: string, to: string): { from: string; to: string } | null {
  const a = Date.parse(`${from}T12:00:00Z`);
  const b = Date.parse(`${to}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  const len = Math.round((b - a) / DAY_MS) + 1;
  const prevTo = a - DAY_MS;
  const prevFrom = prevTo - (len - 1) * DAY_MS;
  const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { from: ymd(prevFrom), to: ymd(prevTo) };
}

// Leaderboard: median cycle time decides (faster wins). Volume only breaks ties: more merged PRs, then more PRs raised.
// People with no merged PR have no cycle time yet, so they rank after everyone who has one.
export function calculateLeaderboard<T extends KpiRecord & { raisedBy: string }>(prs: T[], limit = 10) {
  const rows = [...calculateAuthorKpis(prs).entries()].map(([key, k]) => ({
    key,
    author: prs.find(pr => (pr.raisedBy.trim() || 'Unknown author').toLowerCase() === key)!.raisedBy.trim() || 'Unknown author',
    raised: k.total,
    merged: k.merged,
    medianCycleDays: k.medianCycleDays,
  }));
  rows.sort((a, b) => (a.medianCycleDays === null ? (b.medianCycleDays === null ? 0 : 1) : b.medianCycleDays === null ? -1 : a.medianCycleDays - b.medianCycleDays)
    || b.merged - a.merged || b.raised - a.raised || a.author.localeCompare(b.author));
  return rows.slice(0, limit).map((row, index) => ({ ...row, rank: index + 1 }));
}

export type CycleTimeBand = 'fast' | 'medium' | 'slow';

export const CYCLE_FAST_MAX_DAYS = 3;
export const CYCLE_SLOW_MIN_DAYS = 5;

// <= 3 days fast (green), 3-5 days medium (yellow), > 5 days slow (red). Null when not measurable.
export function getCycleTimeBand(days: number | null): CycleTimeBand | null {
  if (days === null) return null;
  if (days <= CYCLE_FAST_MAX_DAYS) return 'fast';
  return days <= CYCLE_SLOW_MIN_DAYS ? 'medium' : 'slow';
}

export const CYCLE_BAND_COLORS: Record<CycleTimeBand, { row: string; accent: string; text: string }> = {
  fast: { row: 'rgba(36,161,72,0.10)', accent: '#24a148', text: '#0e6027' },
  medium: { row: 'rgba(241,194,27,0.18)', accent: '#f1c21b', text: '#684e00' },
  slow: { row: 'rgba(250,77,86,0.10)', accent: '#fa4d56', text: '#a2191f' },
};

/**
 * PRs that needed a lot of back and forth: strictly more than `minCommits` commits AND strictly more than
 * `minComments` comments. PRs whose commit or comment count could not be loaded are never matched.
 * Most-commented first.
 */
export function getCodeQualityPrs<T extends Pick<PrDataRow, 'commits' | 'commentCount'>>(prs: T[], minCommits = 5, minComments = 10): T[] {
  return prs
    .filter(pr => typeof pr.commits === 'number' && typeof pr.commentCount === 'number' && pr.commits > minCommits && pr.commentCount > minComments)
    .sort((a, b) => (b.commentCount as number) - (a.commentCount as number) || (b.commits as number) - (a.commits as number));
}
