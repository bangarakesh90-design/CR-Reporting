import { useMemo } from 'react';
import type { PrDataRow } from '../api';
import { calculatePrKpis, formatDurationDays, formatPct } from '../utils/prMergeMetrics';
import InfoTip from './InfoTip';
import { PR_INFO } from '../utils/prInfoText';
import type { PrKpiFilter } from '../utils/prMergeMetrics';

interface Props {
  prs: PrDataRow[];
  previousPrs: PrDataRow[] | null;
  loading: boolean;
  activeFilter: PrKpiFilter | null;
  onFilter: (filter: PrKpiFilter | null) => void;
}

type Kpi = ReturnType<typeof calculatePrKpis>;

interface Tile {
  key: string;
  label: string;
  value: string;
  sub?: string;
  hint: string;
  filter?: PrKpiFilter;
  current?: number | null;
  previous?: number | null;
  lowerIsBetter?: boolean;
  unit?: 'days' | 'pct' | 'count';
  severity?: 'warn' | 'bad';
}

const LOW_SAMPLE = 5;

function trend(tile: Tile) {
  const { current, previous } = tile;
  if (current == null || previous == null) return null;
  const diff = current - previous;
  if (Math.abs(diff) < 0.005) return { arrow: '→', text: 'no change', good: null as boolean | null };
  const pct = previous !== 0 ? ` (${diff > 0 ? '+' : ''}${Math.round((diff / previous) * 100)}%)` : '';
  const good = tile.lowerIsBetter === undefined ? null : (diff < 0) === tile.lowerIsBetter;
  const abs = tile.unit === 'days' ? `${Math.abs(Math.round(diff * 100) / 100)}d`
    : tile.unit === 'pct' ? `${Math.abs(Math.round(diff))}pt` : `${Math.abs(Math.round(diff * 10) / 10)}`;
  return { arrow: diff > 0 ? '↑' : '↓', text: `${diff > 0 ? '+' : '-'}${abs}${pct} vs prev`, good };
}

function buildTiles(k: Kpi, p: Kpi | null): Tile[] {
  return [
    { key: 'merged', label: 'PRs Merged', value: String(k.merged), sub: `${k.total} total · ${k.backlog} open/draft · ${k.abandoned} closed`,
      hint: 'Merged PRs in the loaded results. Click to filter the table.', filter: 'merged', current: k.merged, previous: p?.merged, unit: 'count' },
    { key: 'cycle', label: 'Median Cycle Time', value: formatDurationDays(k.medianCycleDays), sub: 'Creation to merge',
      hint: 'Median calendar days from PR creation to merge, merged PRs only.', current: k.medianCycleDays, previous: p?.medianCycleDays, lowerIsBetter: true, unit: 'days' },
    { key: 'first-review', label: 'Time to First Review', value: formatDurationDays(k.medianFirstReviewDays),
      sub: k.p85FirstReviewDays === null ? 'Median' : `Median · p85 ${formatDurationDays(k.p85FirstReviewDays)}`,
      hint: 'Median time from PR creation to the first reviewer comment.', current: k.medianFirstReviewDays, previous: p?.medianFirstReviewDays, lowerIsBetter: true, unit: 'days' },
    { key: 'review-duration', label: 'Review Duration', value: formatDurationDays(k.medianReviewDurationDays), sub: 'First review to merge',
      hint: 'Median Time in Review for merged PRs.', current: k.medianReviewDurationDays, previous: p?.medianReviewDurationDays, lowerIsBetter: true, unit: 'days' },
    { key: 'response', label: 'Author Response', value: formatDurationDays(k.medianAuthorResponseDays), sub: 'First review to latest owner reply',
      hint: 'Median gap between the first reviewer comment and the latest owner comment. Only PRs with both.', current: k.medianAuthorResponseDays, previous: p?.medianAuthorResponseDays, lowerIsBetter: true, unit: 'days' },
    { key: 'merge-rate', label: 'Merge Rate', value: formatPct(k.mergeRatePct), sub: `${k.merged} merged · ${k.abandoned} closed unmerged`,
      hint: 'Merged ÷ (merged + closed without merging). Click to see closed-unmerged PRs.', filter: 'abandoned', current: k.mergeRatePct, previous: p?.mergeRatePct, lowerIsBetter: false, unit: 'pct' },
    { key: 'unreviewed', label: 'Unreviewed Merge %', value: formatPct(k.unreviewedMergePct), sub: `${k.unreviewedMerges} of ${k.merged} merged PRs`,
      hint: 'Merged PRs with no approval (comments are ignored). Click to filter the table.', filter: 'unreviewed', severity: k.unreviewedMergePct === null || k.unreviewedMergePct < 10 ? undefined : k.unreviewedMergePct >= 25 ? 'bad' : 'warn', current: k.unreviewedMergePct, previous: p?.unreviewedMergePct, lowerIsBetter: true, unit: 'pct' },
    { key: 'coverage', label: 'Review Coverage', value: formatPct(k.reviewCoveragePct), sub: 'PRs with a human review',
      hint: 'Share of all PRs that received at least one human review.', current: k.reviewCoveragePct, previous: p?.reviewCoveragePct, lowerIsBetter: false, unit: 'pct' },
    { key: 'comments', label: 'Avg Comments / PR', value: k.avgComments === null ? '\u2014' : k.avgComments.toFixed(1), sub: 'Excludes Copilot',
      hint: 'Mean comment count per PR. Very low may mean rubber-stamping; very high may mean friction.', current: k.avgComments, previous: p?.avgComments, unit: 'count' },
    { key: 'backlog', label: 'Open Backlog', value: String(k.backlog),
      sub: k.oldestOpenDays === null ? 'No open PRs' : `Oldest ${formatDurationDays(k.oldestOpenDays)}`,
      hint: 'Open and draft PRs. Click to filter the table.', filter: 'backlog' },
    { key: 'stuck', label: 'Stuck PRs', value: String(k.stuck), sub: 'Open, no review or idle > 3 days',
      hint: 'Open PRs with no review, or no activity, for more than 3 days. Click to filter the table.', filter: 'stuck', severity: k.stuck > 0 ? 'warn' : undefined },
  ];
}

const HERO = ['merged', 'cycle', 'first-review', 'merge-rate', 'unreviewed'];
const HEALTH = ['review-duration', 'response', 'coverage', 'comments', 'backlog', 'stuck'];
const SEVERITY = {
  warn: { accent: '#f1c21b', value: '#684e00', bg: '#fffbe6' },
  bad: { accent: '#fa4d56', value: '#a2191f', bg: '#fff1f1' },
};

export default function PrKpiStrip({ prs, previousPrs, loading, activeFilter, onFilter }: Props) {
  const kpis = useMemo(() => calculatePrKpis(prs), [prs]);
  const previous = useMemo(() => (previousPrs ? calculatePrKpis(previousPrs) : null), [previousPrs]);
  const tiles = useMemo(() => buildTiles(kpis, previous), [kpis, previous]);
  const byKey = (keys: string[]) => keys.map(key => tiles.find(t => t.key === key)!);

  const render = (tile: Tile, size: 'hero' | 'compact') => {
    const t = loading ? null : trend(tile);
    const active = tile.filter !== undefined && activeFilter === tile.filter;
    const sev = !loading && tile.severity ? SEVERITY[tile.severity] : null;
    const hero = size === 'hero';
    const body = (
      <>
        <span className="block text-xs font-semibold uppercase tracking-wider" style={{ color: '#525252' }}>{tile.label}</span>
        <strong className={`block font-semibold mt-2 ${hero ? 'text-3xl' : 'text-xl'}`} style={{ color: sev ? sev.value : 'var(--interactive)' }}>{loading ? '\u2026' : tile.value}</strong>
        {!loading && tile.sub && <span className="block text-xs mt-1" style={{ color: '#6f6f6f' }}>{tile.sub}</span>}
        {t && <span className="block text-xs mt-1 font-medium" style={{ color: t.good === null ? '#6f6f6f' : t.good ? '#0e6027' : '#a2191f' }}>{t.arrow} {t.text}</span>}
      </>
    );
    const style = hero ? {
      background: active ? '#edf5ff' : sev ? sev.bg : '#ffffff',
      border: active ? '1px solid var(--interactive)' : '1px solid #e0e0e0',
      boxShadow: sev ? `inset 0 4px 0 ${sev.accent}, 0 1px 2px rgba(0,0,0,0.08)` : '0 1px 2px rgba(0,0,0,0.08)',
    } : {
      background: active ? '#edf5ff' : sev ? sev.bg : '#ffffff',
      boxShadow: active ? 'inset 0 0 0 1px var(--interactive)' : sev ? `inset 0 3px 0 ${sev.accent}` : undefined,
    };
    const cls = `${hero ? 'p-5' : 'p-4'} text-left w-full h-full`;
    const info = PR_INFO[tile.key];
    return (
      <div key={tile.key} className="relative" style={{ background: hero ? undefined : '#ffffff' }}>
        {tile.filter ? (
          <button type="button" title={tile.hint} aria-pressed={active} disabled={loading}
            onClick={() => onFilter(active ? null : tile.filter!)} className={cls} style={style}>{body}</button>
        ) : (
          <div title={tile.hint} className={cls} style={style}>{body}</div>
        )}
        {info && <span className="absolute" style={{ top: 8, right: 8 }}><InfoTip label={info.label} meaning={info.meaning} action={info.action} notes={info.notes} /></span>}
      </div>
    );
  };

  return (
    <section aria-label="PR KPIs" aria-busy={loading} className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>Key metrics</h2>
        <InfoTip label={PR_INFO.keyMetrics.label} meaning={PR_INFO.keyMetrics.meaning} notes={[...(PR_INFO.keyMetrics.notes || []), `These follow the Author filter and ignore the PR State buttons.${previous ? '' : ' (Trend arrows appear once the previous period has loaded.)'}`]} />
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        {byKey(HERO).map(tile => render(tile, 'hero'))}
      </div>
      <div className="grid gap-px overflow-hidden" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', background: '#e0e0e0', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
        {byKey(HEALTH).map(tile => render(tile, 'compact'))}
      </div>
      {!loading && kpis.total > 0 && kpis.total < LOW_SAMPLE && (
        <p className="text-xs" role="status" style={{ color: '#684e00' }}>Low sample: only {kpis.total} PR{kpis.total === 1 ? '' : 's'} in this range, so percentages and medians may not be representative. Try a wider date range.</p>
      )}
    </section>
  );
}
