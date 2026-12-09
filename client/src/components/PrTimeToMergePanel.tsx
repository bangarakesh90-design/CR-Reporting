import { useMemo, useState } from 'react';
import type { PrDataRow } from '../api';
import PrCycleTimeChart from './PrCycleTimeChart';
import InfoTip from './InfoTip';
import { PR_INFO } from '../utils/prInfoText';
import { CYCLE_BAND_COLORS, CYCLE_FAST_MAX_DAYS, CYCLE_SLOW_MIN_DAYS, formatMergeDays, getCompletedPrCycleTimes, getCycleTimeBand } from '../utils/prMergeMetrics';
import type { CycleTimeBand } from '../utils/prMergeMetrics';

interface Metrics { count: number; p50: number | null; p85: number | null; p95: number | null }

interface Props {
  prs: PrDataRow[];
  metrics: Metrics;
  available: boolean;
  loading: boolean;
  error: boolean;
  authorLabel: string;
  from: string;
  to: string;
}

const BAND_LABELS: Record<CycleTimeBand, string> = {
  fast: `${CYCLE_FAST_MAX_DAYS} days or less`,
  medium: `Over ${CYCLE_FAST_MAX_DAYS} to ${CYCLE_SLOW_MIN_DAYS} days`,
  slow: `Over ${CYCLE_SLOW_MIN_DAYS} days`,
};

export default function PrTimeToMergePanel({ prs, metrics, available, loading, error, authorLabel, from, to }: Props) {
  const [tab, setTab] = useState<'percentiles' | 'chart'>('percentiles');
  const bands = useMemo(() => {
    const counts: Record<CycleTimeBand, number> = { fast: 0, medium: 0, slow: 0 };
    for (const { cycleTimeDays } of getCompletedPrCycleTimes(prs)) {
      const band = getCycleTimeBand(cycleTimeDays);
      if (band) counts[band] += 1;
    }
    return counts;
  }, [prs]);
  const bandTotal = bands.fast + bands.medium + bands.slow;
  const marks = (['p50', 'p85', 'p95'] as const).map(key => ({ key, value: available ? metrics[key] : null }));
  const max = marks[2].value && marks[2].value > 0 ? marks[2].value : null;
  const pos = (v: number | null) => (max && v !== null ? Math.min(100, (v / max) * 100) : 0);

  const tabStyle = (active: boolean) => ({
    borderBottom: active ? '2px solid var(--interactive)' : '2px solid transparent',
    color: active ? 'var(--interactive)' : '#525252',
  });

  return (
    <section id="pr-insights-panel" aria-label="Time to merge" aria-busy={loading} className="h-full p-5 flex flex-col" style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-sm font-semibold inline-flex items-center gap-1" style={{ color: '#161616' }}>Time to merge <InfoTip label={PR_INFO.timeToMerge.label} meaning={PR_INFO.timeToMerge.meaning} notes={PR_INFO.timeToMerge.notes} action={PR_INFO.timeToMerge.action} /></h2>
          <p className="text-xs mt-1" style={{ color: '#525252' }}>PR creation to merge · calendar days · {authorLabel}</p>
        </div>
        <div role="tablist" aria-label="Time to merge view" className="flex gap-4">
          {(['percentiles', 'chart'] as const).map(id => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="pb-1 text-sm font-medium" style={tabStyle(tab === id)}>
              {id === 'percentiles' ? 'Percentiles' : 'Chart'}
            </button>
          ))}
        </div>
      </div>

      {tab === 'chart' ? (
        <div className="mt-4 flex-1">
          {loading ? <p className="text-sm py-8" role="status">Loading cycle times…</p>
            : error ? <p className="text-sm py-8">Cycle times unavailable.</p>
            : <PrCycleTimeChart prs={prs} authorLabel={authorLabel} from={from} to={to} embedded />}
        </div>
      ) : (
        <div className="mt-5 flex-1">
          <div title="Completed PRs from the loaded date-range results, including PRs merged outside that range. Follows Author; independent of PR State. Nearest rank, rounded up to 0.1 day.">
            <div className="relative" style={{ height: 28 }} aria-hidden="true">
              <div className="absolute left-0 right-0" style={{ top: 11, height: 6, background: '#e0e0e0' }} />
              {max && <div className="absolute left-0" style={{ top: 11, height: 6, width: `${pos(marks[2].value)}%`, background: 'linear-gradient(90deg, #a6c8ff, #0f62fe)' }} />}
              {max && marks.map(m => (
                <span key={m.key} className="absolute" style={{ left: `${pos(m.value)}%`, top: 5, width: 18, height: 18, marginLeft: -9, borderRadius: 9, background: '#ffffff', border: '3px solid var(--interactive)' }} />
              ))}
            </div>
            <div className="grid grid-cols-3 gap-3 mt-3">
              {marks.map(m => (
                <div key={m.key}>
                  <span className="text-xs font-semibold uppercase" style={{ color: '#525252' }}>{m.key}</span>
                  <strong className="block text-xl font-semibold mt-1" style={{ color: 'var(--interactive)' }}>{m.value === null ? '—' : formatMergeDays(m.value)}</strong>
                  <p className="text-xs mt-1" style={{ color: '#525252' }}>{m.key.slice(1)}% merged within</p>
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs mt-3" aria-live="polite" style={{ color: '#6f6f6f' }}>
            {loading ? 'Loading merge times…' : error ? 'Merge times unavailable.'
              : metrics.count > 0 ? `${metrics.count} completed PR${metrics.count === 1 ? '' : 's'} from the loaded results.`
              : 'No completed PRs with valid merge timestamps in these results. Open PRs have no merge duration yet.'}
          </p>

          {available && bandTotal > 0 && (
            <div className="mt-5 pt-4" style={{ borderTop: '1px solid #e0e0e0' }}>
              <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#525252' }}>Merged PRs by cycle time</h3>
              <div className="flex mt-2" style={{ height: 14 }} role="img" aria-label={`Fast ${bands.fast}, medium ${bands.medium}, slow ${bands.slow} merged PRs`}>
                {(['fast', 'medium', 'slow'] as const).map(b => bands[b] > 0 && (
                  <div key={b} title={`${BAND_LABELS[b]}: ${bands[b]}`} style={{ width: `${(bands[b] / bandTotal) * 100}%`, background: CYCLE_BAND_COLORS[b].accent }} />
                ))}
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-xs" style={{ color: '#525252' }}>
                {(['fast', 'medium', 'slow'] as const).map(b => (
                  <li key={b} className="inline-flex items-center gap-2">
                    <span aria-hidden="true" style={{ width: 10, height: 10, background: CYCLE_BAND_COLORS[b].accent }} />
                    {BAND_LABELS[b]} · <strong style={{ color: CYCLE_BAND_COLORS[b].text }}>{bands[b]}</strong> ({Math.round((bands[b] / bandTotal) * 100)}%)
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
