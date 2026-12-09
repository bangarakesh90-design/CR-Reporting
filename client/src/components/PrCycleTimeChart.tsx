import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { PrDataRow } from '../api';
import { formatPrCycleTime, getCompletedPrCycleTimes } from '../utils/prMergeMetrics';

interface Props {
  prs: PrDataRow[];
  authorLabel: string;
  from: string;
  to: string;
  embedded?: boolean;
}

const dateLabel = (value: string) => new Date(value).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

export default function PrCycleTimeChart({ prs, authorLabel, from, to, embedded = false }: Props) {
  const rows = getCompletedPrCycleTimes(prs).map(({ pr, cycleTimeDays }) => ({
    ...pr, cycleTimeDays, label: `${dateLabel(pr.mergedAt!)} · #${pr.prNumber}`,
  }));
  return (
    <section id="pr-cycle-time-chart" aria-label="PR cycle time bar chart" className={embedded ? '' : 'p-5'} style={embedded ? undefined : { background: '#ffffff', border: '1px solid #e0e0e0' }}>
      <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>Cycle time timeline — {authorLabel}</h2>
      <p className="text-xs mt-1 mb-4" style={{ color: '#525252' }}>
        {rows.length} completed PR{rows.length === 1 ? '' : 's'} from results for {from} to {to}.
        {' '}Each bar is one PR, ordered by merge date (UTC). Height is elapsed calendar days from creation to merge.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm py-8 text-center" style={{ color: '#6f6f6f' }}>No completed PR cycle times for this author and date-range result. Unmerged PRs have no merge duration yet.</p>
      ) : (
        <div className="overflow-x-auto" tabIndex={0} aria-label="Scroll through PRs by merge date">
          <div style={{ minWidth: Math.max(embedded ? 260 : 640, rows.length * (embedded ? 70 : 85)), height: embedded ? 260 : 350 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 12, right: 20, left: 14, bottom: 64 }} accessibilityLayer>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e0e0e0" />
                <XAxis dataKey="label" interval={0} angle={-35} textAnchor="end" height={64} tick={{ fontSize: 11, fill: '#525252' }} />
                <YAxis domain={[0, 'auto']} tick={{ fontSize: 11, fill: '#525252' }} label={{ value: 'Cycle time (days)', angle: -90, position: 'insideLeft', fontSize: 11 }} />
                <Tooltip content={({ active, payload }) => {
                  const pr = payload?.[0]?.payload as typeof rows[number] | undefined;
                  if (!active || !pr) return null;
                  return (
                    <div className="p-3 text-xs max-w-sm" style={{ background: '#ffffff', border: '1px solid #c6c6c6', color: '#161616' }}>
                      <p className="font-semibold">{pr.repo} #{pr.prNumber}</p>
                      <p className="mt-1">{pr.title}</p>
                      <p className="mt-2">Author: {pr.raisedBy}</p>
                      <p>Created: {dateLabel(pr.createdAt)}</p>
                      <p>Merged: {dateLabel(pr.mergedAt!)}</p>
                      <p className="font-semibold mt-1">Cycle time: {formatPrCycleTime(pr)}</p>
                    </div>
                  );
                }} />
                <Bar dataKey="cycleTimeDays" name="Cycle time (days)" fill="#0f62fe" maxBarSize={48} minPointSize={2} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}
