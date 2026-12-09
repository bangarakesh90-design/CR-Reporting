import { useMemo } from 'react';
import type { PrDataRow } from '../api';
import InfoTip from './InfoTip';
import { PR_INFO } from '../utils/prInfoText';
import { calculateAuthorCycleTimes, calculateAuthorKpis, formatDurationDays } from '../utils/prMergeMetrics';

interface Props {
  prs: PrDataRow[];
  authors: string[];
  from: string;
  to: string;
  loading: boolean;
  error: boolean;
}

export default function PrAuthorCycleTimes({ prs, authors, from, to, loading, error }: Props) {
  const rows = useMemo(() => calculateAuthorCycleTimes(prs, authors), [prs, authors]);
  const kpis = useMemo(() => calculateAuthorKpis(prs), [prs]);
  return <section id="pr-author-cycle-times" aria-labelledby="pr-author-cycle-title" aria-busy={loading} className="p-5 bg-white border border-gray-200">
    <h2 id="pr-author-cycle-title" className="text-sm font-semibold inline-flex items-center gap-1">Average Cycle Time by Author <InfoTip label={PR_INFO.authorCycle.label} meaning={PR_INFO.authorCycle.meaning} notes={PR_INFO.authorCycle.notes} action={PR_INFO.authorCycle.action} /></h2>
    <p className="text-sm mt-1 text-gray-600">{from} to {to} · Opening to merge, in calendar days</p>
    <p className="text-xs mt-2 text-gray-600">Average = total opening-to-merge time ÷ merged PR count. Uses completed PRs from the loaded date-range results, including those merged outside the range. Follows Author; independent of PR State. Open, unmerged and invalid durations are excluded.</p>
    {loading ? <p role="status" className="py-6 text-sm">Loading cycle times…</p>
      : error ? <p role="status" className="py-6 text-sm">Cycle times unavailable. Click GO to retry.</p>
      : rows.length === 0 ? <p className="py-6 text-sm text-gray-600">No authors or PRs found for this range.</p>
      : <div className="overflow-x-auto mt-4"><table className="w-full text-left text-sm">
        <thead className="bg-gray-100 text-gray-600"><tr><th className="p-3">Author</th><th className="p-3">Merged PRs</th><th className="p-3">PRs Raised</th><th className="p-3">Median Cycle</th><th className="p-3">Median First Review</th><th className="p-3">Reviews Received</th><th className="p-3">Unreviewed Merges</th><th className="p-3">Average Cycle Time</th><th className="p-3">Longest PRs</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.author.toLowerCase()} className="border-t border-gray-200 align-top">
          <th scope="row" className="p-3 font-medium">{row.author}</th>
          <td className="p-3">{row.count}</td>
          {(() => { const k = kpis.get(row.author.toLowerCase()); return <>
            <td className="p-3">{k?.total ?? 0}</td>
            <td className="p-3">{formatDurationDays(k?.medianCycleDays ?? null)}</td>
            <td className="p-3">{formatDurationDays(k?.medianFirstReviewDays ?? null)}</td>
            <td className="p-3">{k?.reviewsReceived ?? 0}</td>
            <td className="p-3" style={{ color: k?.unreviewedMerges ? '#a2191f' : undefined }}>{k?.unreviewedMerges ?? 0}</td>
          </>; })()}
          <td className="p-3"><strong style={{ color: 'var(--interactive)' }}>{formatDurationDays(row.averageDays)}</strong>{!row.count && <p className="text-xs mt-1 text-gray-500">No completed PRs</p>}</td>
          <td className="p-3">{row.count ? <details key={`${row.author}-${from}-${to}`}>
            <summary aria-label={`Top 3 slowest PRs for ${row.author}`} title={`Show the top 3 slowest PRs for ${row.author}`} className="list-none cursor-pointer inline-flex items-center gap-2 text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M12 11v6" /><circle cx="12" cy="7" r="1" fill="currentColor" stroke="none" /></svg>
              <span className="text-xs">Top {row.longestPrs.length}</span>
            </summary>
            <ol className="mt-3 space-y-3 list-decimal pl-5 max-w-xl">{row.longestPrs.map(({ pr, cycleTimeDays }) => <li key={`${pr.repo}-${pr.prNumber}`}>
              <a href={pr.url} target="_blank" rel="noreferrer" className="font-medium hover:underline break-words" style={{ color: 'var(--interactive)' }}>#{pr.prNumber} · {pr.title}</a>
              <p className="text-xs text-gray-600 mt-1">{pr.repo} · <strong>{formatDurationDays(cycleTimeDays)}</strong></p>
            </li>)}</ol>
          </details> : <span className="text-gray-500">—</span>}</td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}
