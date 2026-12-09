import { useMemo, useState } from 'react';
import type { PrDataRow } from '../api';
import InfoTip from './InfoTip';
import { PR_INFO } from '../utils/prInfoText';
import { formatPrCycleTime, formatPrReviewTime, getCodeQualityPrs, getPrCycleTimeDays, getPrReviewTimeDays } from '../utils/prMergeMetrics';

interface Props {
  prs: PrDataRow[];
  from: string;
  to: string;
  loading: boolean;
  error: boolean;
}

const DASH = '—';

type SortKey = 'pr' | 'author' | 'state' | 'commits' | 'comments' | 'ratio' | 'approvals' | 'files' | 'lines' | 'cycle' | 'review';
type SortDir = 'asc' | 'desc';

const COLUMNS: Array<{ key: SortKey; label: string; text?: boolean; title?: string; className: string }> = [
  { key: 'pr', label: 'PR', text: true, className: 'px-4 py-3' },
  { key: 'author', label: 'Raised by', text: true, className: 'px-3 py-3' },
  { key: 'state', label: 'State', text: true, className: 'px-3 py-3' },
  { key: 'commits', label: 'Commits', className: 'px-3 py-3' },
  { key: 'comments', label: 'Comments', className: 'px-3 py-3' },
  { key: 'ratio', label: 'Comments / commit', title: 'Comments per commit: high means a lot of discussion per change', className: 'px-3 py-3' },
  { key: 'approvals', label: 'Approvals', className: 'px-3 py-3' },
  { key: 'files', label: 'Files', className: 'px-3 py-3' },
  { key: 'lines', label: 'Lines', title: 'Lines added plus removed', className: 'px-3 py-3' },
  { key: 'cycle', label: 'Cycle time', className: 'px-3 py-3' },
  { key: 'review', label: 'In review', className: 'px-3 py-3' },
];

// Numeric value a column sorts on; null (unknown) always sorts last.
function sortValue(pr: PrDataRow, key: SortKey): string | number | null {
  switch (key) {
    case 'pr': return pr.title.toLowerCase();
    case 'author': return pr.raisedBy.toLowerCase();
    case 'state': return pr.state;
    case 'commits': return pr.commits ?? null;
    case 'comments': return pr.commentCount ?? null;
    case 'ratio': return typeof pr.commits === 'number' && typeof pr.commentCount === 'number' && pr.commits > 0 ? pr.commentCount / pr.commits : null;
    case 'approvals': return pr.approvalCount ?? null;
    case 'files': return pr.changedFiles ?? null;
    case 'lines': return typeof pr.additions === 'number' && typeof pr.deletions === 'number' ? pr.additions + pr.deletions : null;
    case 'cycle': return getPrCycleTimeDays(pr);
    case 'review': return getPrReviewTimeDays(pr);
  }
}

const stateColors: Record<PrDataRow['state'], { background: string; color: string }> = {
  merged: { background: 'rgba(36,161,72,0.12)', color: '#0e6027' },
  draft: { background: 'rgba(141,141,141,0.16)', color: '#525252' },
  closed: { background: 'rgba(218,30,40,0.12)', color: '#a2191f' },
  open: { background: 'rgba(15,98,254,0.12)', color: '#0043ce' },
};

export default function PrCodeQuality({ prs, from, to, loading, error }: Props) {
  const [minCommits, setMinCommits] = useState(5);
  const [minComments, setMinComments] = useState(10);
  const [sortKey, setSortKey] = useState<SortKey>('comments');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const matched = useMemo(() => getCodeQualityPrs(prs, minCommits, minComments), [prs, minCommits, minComments]);
  const flagged = useMemo(() => [...matched].sort((a, b) => {
    const av = sortValue(a, sortKey);
    const bv = sortValue(b, sortKey);
    if (av === null) return bv === null ? 0 : 1;   // unknown values stay at the bottom in either direction
    if (bv === null) return -1;
    const r = typeof av === 'string' || typeof bv === 'string' ? String(av).localeCompare(String(bv)) : av - bv;
    return (sortDir === 'asc' ? r : -r) || a.prNumber - b.prNumber;
  }), [matched, sortKey, sortDir]);

  function sortBy(key: SortKey, text?: boolean) {
    if (key === sortKey) setSortDir(dir => (dir === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir(text ? 'asc' : 'desc'); }   // numbers start highest-first, text A-Z
  }
  const unknown = useMemo(() => prs.filter(pr => typeof pr.commits !== 'number' || typeof pr.commentCount !== 'number').length, [prs]);
  const th = { fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase' as const, letterSpacing: '0.08em' };
  const numInput = { border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616', width: 72 };

  return (
    <section id="pr-code-quality" aria-labelledby="pr-code-quality-title" aria-busy={loading} className="p-5" style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
      <h2 id="pr-code-quality-title" className="text-sm font-semibold inline-flex items-center gap-1" style={{ color: '#161616' }}>Code Quality · PRs with a lot of back and forth <InfoTip label={PR_INFO.codeQuality.label} meaning={PR_INFO.codeQuality.meaning} notes={PR_INFO.codeQuality.notes} action={PR_INFO.codeQuality.action} /></h2>
      <p className="text-xs mt-1" style={{ color: '#525252' }}>
        {from} to {to} · PRs with more than {minCommits} commits <strong>and</strong> more than {minComments} comments (all states, follows the Author filter).
        Many commits plus many review comments often means unclear requirements, rework or code that was hard to review.
      </p>

      <div className="flex flex-wrap items-end gap-4 mt-3">
        <label className="text-xs" style={{ color: '#525252' }}>
          <span className="block font-semibold uppercase tracking-wider mb-1">More than (commits)</span>
          <input type="number" min={0} value={minCommits} onChange={e => setMinCommits(Math.max(0, Number(e.target.value) || 0))} className="px-2 py-1.5 text-sm" style={numInput} />
        </label>
        <label className="text-xs" style={{ color: '#525252' }}>
          <span className="block font-semibold uppercase tracking-wider mb-1">More than (comments)</span>
          <input type="number" min={0} value={minComments} onChange={e => setMinComments(Math.max(0, Number(e.target.value) || 0))} className="px-2 py-1.5 text-sm" style={numInput} />
        </label>
        {(minCommits !== 5 || minComments !== 10) && (
          <button type="button" onClick={() => { setMinCommits(5); setMinComments(10); }} className="px-3 py-1.5 text-sm font-medium" style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }}>Reset to 5 / 10</button>
        )}
        {!loading && !error && (
          <span className="text-sm font-semibold px-3 py-1.5" style={{ background: flagged.length ? 'rgba(250,77,86,0.12)' : 'rgba(36,161,72,0.12)', color: flagged.length ? '#a2191f' : '#0e6027' }}>
            {flagged.length} of {prs.length} PR{prs.length === 1 ? '' : 's'} flagged{prs.length ? ` (${Math.round((flagged.length / prs.length) * 100)}%)` : ''}
          </span>
        )}
      </div>

      {loading ? <p role="status" className="py-6 text-sm">Loading PRs…</p>
        : error ? <p role="status" className="py-6 text-sm">PR data unavailable. Click GO to retry.</p>
        : flagged.length === 0 ? <p className="py-6 text-sm" style={{ color: '#525252' }}>No PRs have more than {minCommits} commits and more than {minComments} comments in this range.</p>
        : (
          <div className="overflow-x-auto mt-4" style={{ border: '1px solid #e0e0e0' }}>
            <table className="w-full text-left text-sm" style={{ borderCollapse: 'collapse', minWidth: 1100 }}>
              <thead style={{ background: '#f4f4f4' }}>
                <tr>
                  {COLUMNS.map(col => (
                    <th key={col.key} className={`${col.className} whitespace-nowrap`} style={th} title={col.title} aria-sort={sortKey === col.key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button type="button" onClick={() => sortBy(col.key, col.text)} className="inline-flex items-center gap-1 uppercase" style={{ letterSpacing: 'inherit' }} title={`Sort by ${col.label.toLowerCase()}`}>
                        {col.label}
                        <span aria-hidden="true" style={{ color: sortKey === col.key ? 'var(--interactive)' : '#a8a8a8' }}>{sortKey === col.key ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {flagged.map(pr => {
                  const ratio = (pr.commentCount as number) / (pr.commits as number);
                  return (
                    <tr key={`${pr.repo}-${pr.prNumber}`} style={{ borderTop: '1px solid #e0e0e0', background: 'rgba(250,77,86,0.06)', boxShadow: 'inset 4px 0 0 #fa4d56' }}>
                      <td className="px-4 py-3 align-top">
                        <a href={pr.url} target="_blank" rel="noreferrer" className="font-semibold hover:underline" style={{ color: 'var(--interactive)' }}>#{pr.prNumber} · {pr.title}</a>
                        <span className="block text-xs mt-0.5" style={{ color: '#6f6f6f' }}>{pr.repo}</span>
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">{pr.raisedBy}</td>
                      <td className="px-3 py-3 align-top"><span className="px-2 py-1 text-xs font-semibold" style={stateColors[pr.state]}>{pr.state[0].toUpperCase() + pr.state.slice(1)}</span></td>
                      <td className="px-3 py-3 align-top font-semibold" style={{ color: '#a2191f' }}>{pr.commits}</td>
                      <td className="px-3 py-3 align-top font-semibold" style={{ color: '#a2191f' }}>{pr.commentCount}</td>
                      <td className="px-3 py-3 align-top">{Math.round(ratio * 10) / 10}</td>
                      <td className="px-3 py-3 align-top">{pr.approvalCount ?? DASH}</td>
                      <td className="px-3 py-3 align-top">{pr.changedFiles ?? DASH}</td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        {typeof pr.additions === 'number' && typeof pr.deletions === 'number'
                          ? <><span style={{ color: '#0e6027' }}>+{pr.additions}</span> <span style={{ color: '#a2191f' }}>−{pr.deletions}</span></>
                          : DASH}
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">{formatPrCycleTime(pr)}</td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">{formatPrReviewTime(pr)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      {!loading && !error && unknown > 0 && (
        <p className="text-xs mt-3" style={{ color: '#684e00' }}>{unknown} PR{unknown === 1 ? '' : 's'} could not be checked because GitHub did not return their commit or comment counts (often the API rate limit); click GO to retry.</p>
      )}
    </section>
  );
}
