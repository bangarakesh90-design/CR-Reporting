import { useEffect, useMemo, useRef, useState } from 'react';
import { useChatbot } from '../contexts/ChatbotContext';
import * as api from '../api';
import type { PrDataRow, PrDataResponse } from '../api';
import { calculatePrMergeMetrics, CYCLE_BAND_COLORS, getCycleTimeBand, formatPrCycleTime, formatPrReviewTime, getPreviousRange, getPrCycleTimeDays, getTimeToFirstReviewDays, isStuckPr, isUnreviewedMerge, matchesKpiFilter } from '../utils/prMergeMetrics';
import type { PrKpiFilter } from '../utils/prMergeMetrics';
import PrAuthorCycleTimes from '../components/PrAuthorCycleTimes';
import PrLeaderboard from '../components/PrLeaderboard';
import PrTimeToMergePanel from '../components/PrTimeToMergePanel';
import PrCodeQuality from '../components/PrCodeQuality';
import InfoTip from '../components/InfoTip';
import { PR_INFO } from '../utils/prInfoText';
import PrKpiStrip from '../components/PrKpiStrip';
import { snapshotElement } from '../utils/pageSnapshot';
import type { SnapshotFormat } from '../utils/pageSnapshot';
import type { PrDataChatData } from '../chatbot/registry';

interface Props {
  projectId: number | null;
}

function toYmd(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getYesterdayRange(): { from: string; to: string } {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const date = toYmd(yesterday);
  return { from: date, to: date };
}

// Default window: the 30 days up to and including yesterday, so rates and medians have a usable sample.
function getDefaultRange(): { from: string; to: string } {
  const start = new Date();
  start.setDate(start.getDate() - 30);
  return { from: toYmd(start), to: getYesterdayRange().to };
}

function getWeekRange(): { from: string; to: string } {
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0);
  const start = new Date(end);
  const day = start.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diffToMonday);
  return { from: toYmd(start), to: toYmd(end) };
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatState(state: PrDataRow['state']): string {
  if (state === 'open') return 'Open';
  if (state === 'draft') return 'Draft';
  if (state === 'merged') return 'Merged';
  return 'Closed';
}

function stateStyle(state: PrDataRow['state']) {
  if (state === 'merged') return { background: 'rgba(36,161,72,0.12)', color: '#0e6027' };
  if (state === 'draft') return { background: 'rgba(141,141,141,0.16)', color: '#525252' };
  if (state === 'closed') return { background: 'rgba(218,30,40,0.12)', color: '#a2191f' };
  return { background: 'rgba(15,98,254,0.12)', color: '#0043ce' };
}

const KPI_FILTER_LABELS: Record<PrKpiFilter, string> = {
  merged: 'Merged PRs',
  unreviewed: 'Unreviewed merges',
  backlog: 'Open backlog',
  stuck: 'Stuck PRs',
  abandoned: 'Closed without merge',
};

export default function PrDataPage({ projectId }: Props) {
  const defaultRange = useMemo(() => getDefaultRange(), []);
  const [from, setFrom] = useState(defaultRange.from);
  const [to, setTo] = useState(defaultRange.to);
  const { setPageContext } = useChatbot();
  const [appliedRange, setAppliedRange] = useState(defaultRange);
  const [stateFilters, setStateFilters] = useState<PrDataRow['state'][]>([]);
  const [authorFilter, setAuthorFilter] = useState('__all__');
  const [showAuthorCycleTimes, setShowAuthorCycleTimes] = useState(false);
  const [showCodeQuality, setShowCodeQuality] = useState(false);
  const [cycleTimeSort, setCycleTimeSort] = useState<'asc' | 'desc' | null>(null);
  const [kpiFilter, setKpiFilter] = useState<PrKpiFilter | null>(null);
  const [previousPrs, setPreviousPrs] = useState<PrDataRow[] | null>(null);
  const [data, setData] = useState<PrDataResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const pageRef = useRef<HTMLDivElement>(null);
  const [reportMenuOpen, setReportMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  useEffect(() => {
    setAuthorFilter('__all__');
    setShowAuthorCycleTimes(false);
    setCycleTimeSort(null);
    setKpiFilter(null);
    setShowCodeQuality(false);
  }, [projectId]);

  useEffect(() => {
    setData(null);
  if (!projectId) {
      setLoading(false);
      setError('');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');

    api.getPrData(projectId, appliedRange.from, appliedRange.to)
      .then(res => {
        if (!active) return;
        setData(res.data);
      })
      .catch(err => {
        if (!active) return;
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        setError(msg || 'Failed to load PR data');
        setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [projectId, appliedRange]);

  // Previous period of equal length, for KPI trend arrows. Failure just hides the arrows.
  useEffect(() => {
    setPreviousPrs(null);
    const prev = getPreviousRange(appliedRange.from, appliedRange.to);
    // Wait for the main request so the comparison never slows down or competes with it.
    if (!projectId || !prev || loading || !data) return;
    let active = true;
    api.getPrData(projectId, prev.from, prev.to)
      .then(res => { if (active) setPreviousPrs(res.data.prs); })
      .catch(() => { if (active) setPreviousPrs(null); });
    return () => { active = false; };
  }, [projectId, appliedRange, loading, data]);

  useEffect(() => {
    if (!data) { setPageContext(null); return; }
    const prs = data.prs;
    const now = new Date();

    // State counts
    const open = prs.filter(p => p.state === 'open').length;
    const draft = prs.filter(p => p.state === 'draft').length;
    const merged = prs.filter(p => p.state === 'merged').length;
    const closed = prs.filter(p => p.state === 'closed').length;
    const total = prs.length;
    const mergeRate = total > 0 ? Math.round((merged / total) * 100) : 0;
    const stuck = prs.filter(p => isStuckPr(p, now)).length;
    const unreviewed = prs.filter(p => isUnreviewedMerge(p)).length;
    const reviewCoverage = merged > 0 ? Math.round(((merged - unreviewed) / merged) * 100) : 0;

    // Overall cycle time p50
    const mergedCycleDays = prs
      .map(p => getPrCycleTimeDays(p))
      .filter((d): d is number => d !== null)
      .sort((a, b) => a - b);
    const p50 = mergedCycleDays.length
      ? mergedCycleDays[Math.ceil(mergedCycleDays.length * 0.5) - 1]
      : null;

    // Per-author leaderboard (sorted by median cycle time, fastest first)
    const authorMap = new Map<string, number[]>();
    for (const pr of prs) {
      if (pr.state !== 'merged') continue;
      const d = getPrCycleTimeDays(pr);
      if (d === null) continue;
      const key = pr.raisedBy.trim() || 'Unknown';
      if (!authorMap.has(key)) authorMap.set(key, []);
      authorMap.get(key)!.push(d);
    }
    const leaderboard = [...authorMap.entries()]
      .map(([author, days]) => {
        const sorted = [...days].sort((a, b) => a - b);
        const med = sorted[Math.ceil(sorted.length * 0.5) - 1];
        return { author, merged: days.length, medianDays: med };
      })
      .sort((a, b) => a.medianDays - b.medianDays)
      .slice(0, 10);

    // Time to first review median
    const reviewTimes = prs
      .map(p => getTimeToFirstReviewDays(p))
      .filter((d): d is number => d !== null)
      .sort((a, b) => a - b);
    const medReviewTime = reviewTimes.length
      ? reviewTimes[Math.ceil(reviewTimes.length * 0.5) - 1]
      : null;

    const fmt = (d: number | null) => d !== null ? `${Math.round(d * 100) / 100} days` : 'N/A';

    const lines = [
      `PR Analytics from ${appliedRange.from} to ${appliedRange.to}`,
      `Total PRs: ${total} | Open: ${open} | Draft: ${draft} | Merged: ${merged} | Closed: ${closed}`,
      `Merge rate: ${mergeRate}%`,
      `Median cycle time (creation to merge): ${fmt(p50)}`,
      `Median time to first review: ${fmt(medReviewTime)}`,
      `Review coverage (at least 1 approval): ${reviewCoverage}%`,
      `Open backlog: ${open + draft} PRs`,
      `Stuck PRs (no review or idle >3 days): ${stuck}`,
      `Unreviewed merges: ${unreviewed}`,
    ];

    if (leaderboard.length > 0) {
      lines.push(`\nLeaderboard — top authors by median cycle time (fastest first):`);
      leaderboard.forEach((row, i) =>
        lines.push(`  ${i + 1}. ${row.author}: ${row.merged} merged, median ${fmt(row.medianDays)}`),
      );
    }

    if (data.repos.length > 0) lines.push(`\nRepositories: ${data.repos.join(', ')}`);
    if (data.selectedPeople.length > 0) lines.push(`Team members tracked: ${data.selectedPeople.join(', ')}`);

    // Individual PR listing so the bot can answer per-PR questions
    if (prs.length > 0) {
      const prRows = [...prs]
        .map(p => {
          const ct = getPrCycleTimeDays(p);
          const rt = getTimeToFirstReviewDays(p);
          return { ...p, ct, rt };
        })
        .sort((a, b) => (b.ct ?? -1) - (a.ct ?? -1));

      lines.push(`\nPRs (sorted by cycle time desc):`);
      prRows.slice(0, 30).forEach(p => {
        const ct = p.ct !== null ? `${Math.round(p.ct * 10) / 10}d` : '-';
        const rt = p.rt !== null ? `rv:${Math.round(p.rt * 10) / 10}d` : 'rv:-';
        const flags = `${isStuckPr(p, now) ? '[STUCK]' : ''}${isUnreviewedMerge(p) ? '[NOREVIEW]' : ''}`;
        const title = p.title.length > 50 ? p.title.slice(0, 50) + '…' : p.title;
        lines.push(`  PR#${p.prNumber}${flags} ${p.raisedBy} ct:${ct} ${rt} apr:${p.approvalCount ?? 0} [${p.state}] ${title}`);
      });
    }

    const chatData: PrDataChatData = {
      projectName: data.projectName || undefined,
      from: appliedRange.from,
      to: appliedRange.to,
      repos: data.repos,
      people: data.selectedPeople,
      prs: prs.map(p => ({
        prNumber: p.prNumber,
        repo: p.repo,
        title: p.title,
        author: p.raisedBy,
        state: p.state,
        cycleTimeDays: getPrCycleTimeDays(p),
        reviewTimeDays: getTimeToFirstReviewDays(p),
        approvals: p.approvalCount ?? 0,
        stuck: isStuckPr(p, now),
        unreviewed: isUnreviewedMerge(p),
      })),
    };

    setPageContext({ pageName: 'PR Data', projectName: data.projectName || undefined, summary: lines.join('\n'), data: chatData });
    return () => setPageContext(null);
  }, [data, appliedRange, setPageContext]);

  const authors = useMemo(() => {
    const names = new Map<string, string>();
    for (const name of [...(data?.selectedPeople || []), ...(data?.prs || []).map(pr => pr.raisedBy)]) {
      const trimmed = name.trim();
      if (trimmed) names.set(trimmed.toLowerCase(), trimmed);
    }
    if (authorFilter !== '__all__' && !names.has(authorFilter)) names.set(authorFilter, authorFilter);
    return [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data, authorFilter]);

  const authorPrs = useMemo(() => {
    const all = data?.prs || [];
    return authorFilter === '__all__' ? all : all.filter(pr => pr.raisedBy.trim().toLowerCase() === authorFilter);
  }, [data, authorFilter]);

  const previousAuthorPrs = useMemo(() => {
    if (!previousPrs) return null;
    return authorFilter === '__all__' ? previousPrs : previousPrs.filter(pr => pr.raisedBy.trim().toLowerCase() === authorFilter);
  }, [previousPrs, authorFilter]);

  const filteredPrs = useMemo(() => {
    const now = new Date();
    return authorPrs.filter(pr => (stateFilters.length === 0 || stateFilters.includes(pr.state))
      && (!kpiFilter || matchesKpiFilter(pr, kpiFilter, now)));
  }, [authorPrs, stateFilters, kpiFilter]);

  const sortedPrs = useMemo(() => {
    if (!cycleTimeSort) return filteredPrs;
    return [...filteredPrs].sort((a, b) => {
      const aDays = getPrCycleTimeDays(a);
      const bDays = getPrCycleTimeDays(b);
      // Unmerged or invalid durations stay at the bottom in either direction.
      if (aDays === null) return bDays === null ? 0 : 1;
      if (bDays === null) return -1;
      return cycleTimeSort === 'asc' ? aDays - bDays : bDays - aDays;
    });
  }, [filteredPrs, cycleTimeSort]);

  const stateCounts = useMemo(() => {
    const all = authorPrs;
    return {
      all: all.length,
      open: all.filter(pr => pr.state === 'open').length,
      draft: all.filter(pr => pr.state === 'draft').length,
      merged: all.filter(pr => pr.state === 'merged').length,
      closed: all.filter(pr => pr.state === 'closed').length,
    };
  }, [authorPrs]);

  const mergeMetrics = useMemo(() => calculatePrMergeMetrics(authorPrs), [authorPrs]);
  const mergeMetricsAvailable = !loading && !error && !!data;
  const authorLabel = authorFilter === '__all__' ? 'All Authors' : authors.find(([login]) => login === authorFilter)?.[1] || authorFilter;
  const validRange = !!from && !!to && from <= to;
  const hasPendingDates = from !== appliedRange.from || to !== appliedRange.to;

    // Snapshot of the whole page: both optional panels are opened for the capture and restored afterwards.
  async function exportReport(format: SnapshotFormat) {
    if (!pageRef.current || exporting) return;
    setReportMenuOpen(false);
    setExportError('');
    setExporting(true);
    const restore = { cycle: showAuthorCycleTimes, quality: showCodeQuality };
    setShowAuthorCycleTimes(true);
    setShowCodeQuality(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 500));
      const safe = (value: string) => value.replace(/[^A-Za-z0-9_-]+/g, '_');
      await snapshotElement(pageRef.current, `PR_Data_${safe(data?.projectName || `project_${projectId}`)}_${appliedRange.from}_to_${appliedRange.to}`, format);
    } catch {
      setExportError('Could not create the report. Try again, or narrow the date range for very large result sets.');
    } finally {
      setShowAuthorCycleTimes(restore.cycle);
      setShowCodeQuality(restore.quality);
      setExporting(false);
    }
  }

  if (!projectId) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-gray-400">
        <span className="material-symbols-outlined text-6xl mb-4">merge</span>
        <p className="text-lg font-medium">No project selected</p>
        <p className="text-sm mt-1">Select a project from the top bar to view PR data</p>
      </div>
    );
  }

  return (
    <div ref={pageRef} className="space-y-6">
      <div data-snapshot-only style={{ display: 'none', borderBottom: '2px solid #161616', paddingBottom: 12 }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, color: '#161616' }}>PR Data Report{data?.projectName ? ` — ${data.projectName}` : ''}</h1>
        <p style={{ fontSize: 13, color: '#525252', marginTop: 4 }}>
          {appliedRange.from} to {appliedRange.to} · Author: {authorLabel} · {stateFilters.length === 0 ? 'All states' : `States: ${stateFilters.join(', ')}`}
          {kpiFilter ? ` · KPI filter: ${KPI_FILTER_LABELS[kpiFilter]}` : ''} · {filteredPrs.length} pull requests · Generated {new Date().toLocaleString()}
        </p>
      </div>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-normal" style={{ color: '#161616' }}>PR Data</h1>
          <p className="text-sm mt-1" style={{ color: '#525252' }}>
            Pull requests raised by the GitHub people selected in Project Settings, across all PR states in the chosen date range.
          </p>
        </div>
        <div data-snapshot-hide className="flex items-center gap-3 flex-wrap">
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={reportMenuOpen}
              disabled={exporting || loading || !data}
              onClick={() => setReportMenuOpen(value => !value)}
              className="px-4 py-2 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ border: '1px solid #161616', background: '#161616', color: '#ffffff' }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{exporting ? 'hourglass_top' : 'ios_share'}</span>
              {exporting ? 'Creating report…' : 'Report'}
            </button>
            {reportMenuOpen && (
              <div role="menu" className="absolute right-0 mt-1 z-20 w-56" style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}>
                <button type="button" role="menuitem" onClick={() => exportReport('png')} className="block w-full text-left px-4 py-3 text-sm hover:bg-gray-100" style={{ color: '#161616' }}>Download as image (PNG)</button>
                <button type="button" role="menuitem" onClick={() => exportReport('pdf')} className="block w-full text-left px-4 py-3 text-sm hover:bg-gray-100" style={{ color: '#161616', borderTop: '1px solid #e0e0e0' }}>Download as PDF</button>
              </div>
            )}
          </div>
          <button type="button" aria-expanded={showAuthorCycleTimes} aria-controls="pr-author-cycle-times" onClick={() => setShowAuthorCycleTimes(value => !value)} className="px-4 py-2 text-sm font-medium" style={{ border: '1px solid var(--interactive)', background: showAuthorCycleTimes ? 'var(--interactive)' : '#ffffff', color: showAuthorCycleTimes ? '#ffffff' : 'var(--interactive)' }}>Cycle Time</button>
          <button type="button" aria-expanded={showCodeQuality} aria-controls="pr-code-quality" onClick={() => setShowCodeQuality(value => !value)} className="px-4 py-2 text-sm font-medium" style={{ border: '1px solid var(--interactive)', background: showCodeQuality ? 'var(--interactive)' : '#ffffff', color: showCodeQuality ? '#ffffff' : 'var(--interactive)' }}>Code Quality</button>
          {kpiFilter && (
            <span className="px-3 py-2 text-sm inline-flex items-center gap-2" style={{ background: '#edf5ff', border: '1px solid var(--interactive)', color: '#161616' }}>
              KPI filter: {KPI_FILTER_LABELS[kpiFilter]}
              <button type="button" aria-label="Clear KPI filter" onClick={() => setKpiFilter(null)} style={{ color: 'var(--interactive)' }}>Clear</button>
            </span>
          )}
        </div>
      </div>

      {exportError && (
        <p role="alert" data-snapshot-hide className="p-4 text-sm" style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28', color: '#a2191f' }}>{exportError}</p>
      )}

      <form
        data-snapshot-hide
        onSubmit={event => {
          event.preventDefault();
          if (validRange && !loading) setAppliedRange({ from, to });
        }}
        className="px-5 py-4"
        style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}
      >
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: '#6f6f6f' }}>From</label>
            <input type="date" aria-label="From date" required value={from} onChange={e => setFrom(e.target.value)} className="px-3 py-2 text-sm" style={{ border: '1px solid #c6c6c6', color: '#161616', background: '#ffffff' }} />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: '#6f6f6f' }}>To</label>
            <input type="date" aria-label="To date" required value={to} onChange={e => setTo(e.target.value)} className="px-3 py-2 text-sm" style={{ border: '1px solid #c6c6c6', color: '#161616', background: '#ffffff' }} />
          </div>
          <button
            type="submit"
            disabled={!validRange || loading}
            className="px-4 py-2 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ border: '1px solid var(--interactive)', background: 'var(--interactive)', color: '#ffffff' }}
          >
            GO
          </button>
          <button
            type="button"
            onClick={() => {
              const range = getWeekRange();
              setFrom(range.from);
              setTo(range.to);
            }}
            className="px-4 py-2 text-sm font-medium"
            style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }}
          >
            This Week
          </button>
          <div className="min-w-[200px]">
            <label htmlFor="pr-author" className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: '#6f6f6f' }}>Author</label>
            <select
              id="pr-author"
              value={authorFilter}
              onChange={event => setAuthorFilter(event.target.value)}
              disabled={loading || !data}
              className="px-3 py-2 text-sm w-full disabled:opacity-50"
              style={{ border: '1px solid #c6c6c6', color: '#161616', background: '#ffffff' }}
            >
              <option value="__all__">All Authors</option>
              {authors.map(([login, name]) => <option key={login} value={login}>{name}</option>)}
            </select>
          </div>
          <div role="group" aria-label="PR State">
            <span className="block text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: '#6f6f6f' }}>PR State</span>
            <div className="flex flex-wrap gap-2">
              {(['open', 'draft', 'merged', 'closed'] as const).map(state => {
                const on = stateFilters.includes(state);
                return (
                  <button
                    key={state}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setStateFilters(current => on ? current.filter(item => item !== state) : [...current, state])}
                    className="px-3 py-2 text-sm font-medium"
                    style={{ border: on ? '1px solid var(--interactive)' : '1px solid #c6c6c6', background: on ? 'var(--interactive)' : '#ffffff', color: on ? '#ffffff' : '#161616' }}
                  >
                    {formatState(state)} ({stateCounts[state]})
                  </button>
                );
              })}
              {stateFilters.length > 0 && (
                <button type="button" onClick={() => setStateFilters([])} className="px-2 py-2 text-sm" style={{ color: 'var(--interactive)' }}>Clear</button>
              )}
            </div>
          </div>
        </div>
        <p className="mt-3 text-xs" aria-live="polite" style={{ color: '#525252' }}>
          {loading ? 'Loading' : error ? 'Requested' : 'Showing'}: {appliedRange.from} to {appliedRange.to}.
          {authorFilter !== '__all__' && ` Author: ${authors.find(([login]) => login === authorFilter)?.[1] || authorFilter}.`}
          {` ${stateFilters.length === 0 ? `All states (${stateCounts.all})` : `${stateFilters.length} state${stateFilters.length === 1 ? '' : 's'} selected`}.`}
          {!validRange ? ' Select valid From and To dates, with From on or before To.'
            : hasPendingDates ? ' Dates changed. Click GO to apply.' : ''}
        </p>
      </form>

      <PrKpiStrip prs={authorPrs} previousPrs={previousAuthorPrs} loading={loading || !!error || !data} activeFilter={kpiFilter} onFilter={setKpiFilter} />

      <div className="grid gap-4 lg:grid-cols-2 items-stretch">
        <PrTimeToMergePanel prs={authorPrs} metrics={mergeMetrics} available={mergeMetricsAvailable} loading={loading} error={!!error} authorLabel={authorLabel} from={appliedRange.from} to={appliedRange.to} />
        <PrLeaderboard prs={data?.prs || []} selectedAuthor={authorFilter} loading={loading} error={!!error || (!loading && !data)} onSelect={setAuthorFilter} />
      </div>

      {!loading && data?.githubAuthError && (
        <p role="alert" className="p-4 text-sm" style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28', color: '#a2191f' }}>
          GitHub rejected the saved token (401 Bad credentials), so no pull requests could be loaded. The token has probably expired or been revoked.
          Create a new personal access token on GitHub and save it in Project Settings, then click GO.
        </p>
      )}

      {!loading && data?.rateLimitedUntil && (
        <p role="alert" className="p-4 text-sm" style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28', color: '#a2191f' }}>
          GitHub API rate limit reached. Results are incomplete until it resets at {new Date(data.rateLimitedUntil).toLocaleTimeString()}. Wait until then and click GO again.
        </p>
      )}

      {!loading && data && !!data.failedRepos?.length && !data.rateLimitedUntil && !data.githubAuthError && (
        <p role="status" className="p-4 text-sm" style={{ background: '#fff8e1', color: '#684e00' }}>
          Partial results: could not load {data.failedRepos.join(', ')}. The table, metrics and chart use the repositories that loaded successfully.
        </p>
      )}

      {error && (
        <div className="p-4" style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28', color: '#a2191f' }}>
          {error}
        </div>
      )}

      {showCodeQuality && <PrCodeQuality prs={authorPrs} from={appliedRange.from} to={appliedRange.to} loading={loading} error={!!error || (!loading && !data)} />}

      {showAuthorCycleTimes && <PrAuthorCycleTimes prs={authorPrs} authors={authorFilter === '__all__' ? authors.map(([, name]) => name) : [authorLabel]} from={appliedRange.from} to={appliedRange.to} loading={loading} error={!!error} />}

      {loading && (
        <div className="flex flex-col items-center justify-center min-h-[30vh] text-gray-400">
          <svg className="animate-spin h-10 w-10 text-primary mb-4" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
          </svg>
          <p className="text-sm">Loading PR data…</p>
        </div>
      )}

      {!loading && !error && data && filteredPrs.length === 0 && (
        <div className="p-6" style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
          <p className="text-sm" style={{ color: '#525252' }}>
            No PRs matched the selected author, date range, and state filter.
          </p>
        </div>
      )}

      {!loading && !error && data && filteredPrs.length > 0 && (
        <div className="overflow-hidden" style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
          <div className="px-5 py-4" style={{ borderBottom: '1px solid #e0e0e0' }}>
            <h2 className="text-sm font-semibold inline-flex items-center gap-1" style={{ color: '#161616' }}>Pull Request List <span className="font-normal" style={{ color: '#6f6f6f' }}>({filteredPrs.length} visible)</span> <InfoTip label={PR_INFO.prList.label} meaning={PR_INFO.prList.meaning} notes={PR_INFO.prList.notes} action={PR_INFO.prList.action} /></h2>
            <ul className="flex flex-wrap gap-4 mt-2 text-xs" aria-label="Row colour legend" style={{ color: '#525252' }}>
              {([['fast', 'Cycle time 3 days or less'], ['medium', 'Over 3 to 5 days'], ['slow', 'Over 5 days']] as const).map(([band, label]) => (
                <li key={band} className="inline-flex items-center gap-2"><span aria-hidden="true" style={{ width: 12, height: 12, background: CYCLE_BAND_COLORS[band].row, border: `1px solid ${CYCLE_BAND_COLORS[band].accent}`, borderLeftWidth: 4 }} />{label}</li>
              ))}
              <li style={{ color: '#6f6f6f' }}>Unmerged PRs are not coloured</li>
            </ul>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left" style={{ borderCollapse: 'collapse', minWidth: 1480 }}>
              <thead style={{ background: '#f4f4f4', borderBottom: '1px solid #e0e0e0' }}>
                <tr>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>PR</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Repo</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>State</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Raised By</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Owner</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Created</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Updated</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Merged</th>
                  <th className="px-4 py-3 whitespace-nowrap" aria-sort={cycleTimeSort === 'asc' ? 'ascending' : cycleTimeSort === 'desc' ? 'descending' : 'none'} style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    <button
                      type="button"
                      onClick={() => setCycleTimeSort(value => value === 'asc' ? 'desc' : 'asc')}
                      title={`Sort by cycle time: ${cycleTimeSort === 'asc' ? 'longest first' : 'shortest first'}. Unmerged PRs stay last.`}
                      className="inline-flex items-center gap-2 uppercase hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
                      style={{ letterSpacing: 'inherit' }}
                    >
                      Cycle Time <span aria-hidden="true">{cycleTimeSort === 'asc' ? '\u2191' : cycleTimeSort === 'desc' ? '\u2193' : '\u2195'}</span>
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap" title="Calendar days from first human review/comment to merge, or now while open. Stops at closure for unmerged closed PRs." style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Time in Review</th>
                  <th className="px-4 py-3 whitespace-nowrap" title="All discussion comments, inline comments and written review summaries on the PR, including author replies. Copilot comments are excluded." style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>PR Comments</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Closed</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>First Reviewer Comment</th>
                  <th className="px-4 py-3" style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Latest Owner Comment</th>
                </tr>
              </thead>
              <tbody>
                {sortedPrs.map((pr, index) => {
                  const band = getCycleTimeBand(getPrCycleTimeDays(pr));
                  const colors = band ? CYCLE_BAND_COLORS[band] : null;
                  return (
                  <tr key={`${pr.repo}-${pr.prNumber}`} style={{ borderTop: index === 0 ? 'none' : '1px solid #e0e0e0', background: colors?.row, boxShadow: colors ? `inset 4px 0 0 ${colors.accent}` : undefined }}>
                    <td className="px-4 py-3 align-top">
                      <a href={pr.url} target="_blank" rel="noreferrer" className="block text-sm font-semibold hover:underline" style={{ color: 'var(--interactive)' }}>
                        #{pr.prNumber} · {pr.title}
                      </a>
                    </td>
                    <td className="px-4 py-3 align-top text-sm" style={{ color: '#525252' }}>{pr.repo}</td>
                    <td className="px-4 py-3 align-top text-sm">
                      <span className="px-2 py-1 text-xs font-semibold" style={stateStyle(pr.state)}>{formatState(pr.state)}</span>
                      {isUnreviewedMerge(pr) && <span className="block mt-1 px-2 py-1 text-xs font-semibold w-fit" title="Merged without any approval" style={{ background: 'rgba(255,131,43,0.16)', color: '#8a3800' }}>Unreviewed</span>}
                      {isStuckPr(pr) && <span className="block mt-1 px-2 py-1 text-xs font-semibold w-fit" title="No review, or no activity, for more than 3 days" style={{ background: 'rgba(218,30,40,0.12)', color: '#a2191f' }}>Stuck</span>}
                    </td>
                    <td className="px-4 py-3 align-top text-sm" style={{ color: '#161616' }}>{pr.raisedBy}</td>
                    <td className="px-4 py-3 align-top text-sm" style={{ color: '#161616' }}>{pr.owner}</td>
                    <td className="px-4 py-3 align-top text-sm" style={{ color: '#525252' }}>{formatDateTime(pr.createdAt)}</td>
                    <td className="px-4 py-3 align-top text-sm" style={{ color: '#525252' }}>{formatDateTime(pr.updatedAt)}</td>
                    <td className="px-4 py-3 align-top text-sm" style={{ color: '#525252' }}>{formatDateTime(pr.mergedAt)}</td>
                    <td className="px-4 py-3 align-top text-sm whitespace-nowrap" style={{ color: '#525252' }}>{formatPrCycleTime(pr)}</td>
                    <td className="px-4 py-3 align-top text-sm whitespace-nowrap" style={{ color: '#525252' }}>
                      {formatPrReviewTime(pr)}
                      {pr.firstHumanReviewAt && !pr.mergedAt && !pr.closedAt && (pr.state === 'open' || pr.state === 'draft') && (
                        <span className="block text-xs mt-1" style={{ color: '#6f6f6f' }}>Ongoing</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-sm" title={pr.commentCount == null ? 'Comment data unavailable' : 'Excludes Copilot comments'} style={{ color: '#525252' }}>{pr.commentCount ?? '\u2014'}</td>
                    <td className="px-4 py-3 align-top text-sm" style={{ color: '#525252' }}>{formatDateTime(pr.closedAt)}</td>
                    <td className="px-4 py-3 align-top text-sm" title={(getTimeToFirstReviewDays(pr) ?? 0) > 1 ? 'First review came more than 1 day after the PR was created' : undefined} style={(getTimeToFirstReviewDays(pr) ?? 0) > 1 ? { color: '#da1e28', fontWeight: 600 } : { color: '#525252' }}>{formatDateTime(pr.firstReviewerCommentAt)}</td>
                    <td className="px-4 py-3 align-top text-sm" style={{ color: '#525252' }}>{formatDateTime(pr.latestOwnerCommentAt)}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
