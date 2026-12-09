import { useMemo } from 'react';
import type { PrDataRow } from '../api';
import InfoTip from './InfoTip';
import { PR_INFO } from '../utils/prInfoText';
import { calculateLeaderboard, CYCLE_BAND_COLORS, formatDurationDays, getCycleTimeBand } from '../utils/prMergeMetrics';

interface Props {
  prs: PrDataRow[];
  selectedAuthor: string;
  loading: boolean;
  error: boolean;
  onSelect: (authorKey: string) => void;
}

const PODIUM = [
  { label: '1st place', icon: 'emoji_events', color: '#b8860b', bg: 'rgba(241,194,27,0.22)' },
  { label: '2nd place', icon: 'military_tech', color: '#6f7a85', bg: 'rgba(141,153,165,0.20)' },
  { label: '3rd place', icon: 'military_tech', color: '#a0522d', bg: 'rgba(205,127,50,0.18)' },
];

export default function PrLeaderboard({ prs, selectedAuthor, loading, error, onSelect }: Props) {
  const rows = useMemo(() => calculateLeaderboard(prs, 10), [prs]);
  const th = { fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase' as const, letterSpacing: '0.08em' };
  return (
    <section aria-label="PR leaderboard" className="h-full p-5" style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
      <h2 className="text-sm font-semibold inline-flex items-center gap-1" style={{ color: '#161616' }}>Leaderboard · Top 10 <span className="font-normal" style={{ color: '#6f6f6f' }}>· All authors</span> <InfoTip label={PR_INFO.leaderboard.label} meaning={PR_INFO.leaderboard.meaning} notes={PR_INFO.leaderboard.notes} action={PR_INFO.leaderboard.action} /></h2>
      <p className="text-xs mt-1" style={{ color: '#525252' }}>Ranked by median cycle time (faster wins). Merged and raised PR counts only break ties.</p>
      {loading ? <p className="text-sm py-6" role="status">Loading leaderboard…</p>
        : error ? <p className="text-sm py-6">Leaderboard unavailable.</p>
        : rows.length === 0 ? <p className="text-sm py-6" style={{ color: '#525252' }}>No PRs in this range.</p>
        : <div className="overflow-x-auto mt-3">
          <table className="w-full text-left text-sm" style={{ borderCollapse: 'collapse' }}>
            <thead><tr>
              <th className="py-2 pl-2 pr-3" style={th}>#</th>
              <th className="py-2 pr-3" style={th}>Author</th>
              <th className="py-2 pr-3" style={th}>Merged / Raised</th>
              <th className="py-2" style={th} title="Median creation-to-merge time of merged PRs">Median Cycle</th>
            </tr></thead>
            <tbody>{rows.map(row => {
              const active = row.key === selectedAuthor;
              const podium = row.rank <= 3 ? PODIUM[row.rank - 1] : null;
              const band = getCycleTimeBand(row.medianCycleDays);
              return <tr key={row.key} style={{ borderTop: '1px solid #e0e0e0', background: active ? '#edf5ff' : podium?.bg, boxShadow: active ? 'inset 4px 0 0 var(--interactive)' : undefined }}>
                <td className="py-2 pl-2 pr-3 font-semibold whitespace-nowrap" style={{ color: podium?.color ?? '#525252' }}>
                  {podium ? <span className="material-symbols-outlined align-middle" role="img" aria-label={podium.label} title={podium.label} style={{ fontSize: 22, fontVariationSettings: "'FILL' 1" }}>{podium.icon}</span> : row.rank}
                </td>
                <td className="py-2 pr-3">
                  <button type="button" title={active ? 'Show all authors' : `Filter to ${row.author}`} onClick={() => onSelect(active ? '__all__' : row.key)} className="text-left hover:underline" style={{ color: '#161616' }}>{row.author}</button>
                </td>
                <td className="py-2 pr-3" style={{ minWidth: 130 }}>
                  <div className="flex items-center gap-2">
                    <div role="img" aria-label={`${row.merged} of ${row.raised} merged`} style={{ flex: 1, height: 8, background: '#e0e0e0' }}>
                      <div style={{ width: `${row.raised ? (row.merged / row.raised) * 100 : 0}%`, height: '100%', background: '#24a148' }} />
                    </div>
                    <span className="whitespace-nowrap text-xs"><strong style={{ color: row.merged ? '#0e6027' : '#6f6f6f' }}>{row.merged}</strong> / {row.raised}</span>
                  </div>
                </td>
                <td className="py-2 pr-2 whitespace-nowrap">{band
                  ? <span className="px-2 py-1 text-xs font-semibold" style={{ background: CYCLE_BAND_COLORS[band].row, color: CYCLE_BAND_COLORS[band].text, border: `1px solid ${CYCLE_BAND_COLORS[band].accent}` }}>{formatDurationDays(row.medianCycleDays)}</span>
                  : formatDurationDays(row.medianCycleDays)}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
    </section>
  );
}
