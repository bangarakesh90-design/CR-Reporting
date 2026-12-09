import { useEffect, useState } from 'react';
import {
  ComposedChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ReferenceLine, ResponsiveContainer, Dot
} from 'recharts';
import type { JiraSprintMeta } from '../../types';

interface Props {
  meta: JiraSprintMeta;
}

function buildChartData(meta: JiraSprintMeta): Array<{ day: number; ideal: number; actual?: number }> {
  if (!meta.startDate || !meta.endDate) return [];

  const start = new Date(meta.startDate);
  const end   = new Date(meta.endDate);
  const today = new Date();

  const msPerDay = 1000 * 60 * 60 * 24;
  const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / msPerDay));
  const daysElapsed = Math.min(
    totalDays,
    Math.max(0, Math.round((today.getTime() - start.getTime()) / msPerDay))
  );

  const committed  = meta.committedPoints;
  const remaining  = committed - meta.completedPoints;
  const dailyIdeal = committed / totalDays;

  const data: Array<{ day: number; ideal: number; actual?: number }> = [];

  for (let d = 0; d <= totalDays; d++) {
    const idealPts = Math.max(0, committed - dailyIdeal * d);
    const point: { day: number; ideal: number; actual?: number } = {
      day: d,
      ideal: Math.round(idealPts * 10) / 10
    };
    if (d === 0) {
      point.actual = committed;
    } else if (d === daysElapsed) {
      point.actual = Math.max(0, remaining);
    }
    data.push(point);
  }

  return data;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ActualDot(props: any) {
  const { cx, cy, payload } = props;
  if (payload.actual === undefined) return null;
  return <Dot cx={cx} cy={cy} r={4} fill="#F26522" stroke="#fff" strokeWidth={2} />;
}

const toDateInput = (value: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export default function SprintBurndownChart({ meta: sprintMeta }: Props) {
  // The sprint's own dates are the default; the start/end can be changed to look at any window.
  const defaultStart = toDateInput(sprintMeta.startDate);
  const defaultEnd = toDateInput(sprintMeta.endDate);
  const [startInput, setStartInput] = useState(defaultStart);
  const [endInput, setEndInput] = useState(defaultEnd);
  useEffect(() => { setStartInput(defaultStart); setEndInput(defaultEnd); }, [defaultStart, defaultEnd]);
  const validRange = !!startInput && !!endInput && startInput < endInput;
  const isCustom = startInput !== defaultStart || endInput !== defaultEnd;
  const meta: JiraSprintMeta = validRange && isCustom
    ? { ...sprintMeta, startDate: `${startInput}T00:00:00`, endDate: `${endInput}T00:00:00` }
    : sprintMeta;

  if (sprintMeta.committedPoints === 0) {
    return (
      <div className="flex items-center justify-center h-40 text-gray-400 text-sm">
        <span className="material-symbols-outlined mr-2 text-gray-300">bar_chart</span>
        No story points estimated for this sprint
      </div>
    );
  }

  if (!sprintMeta.startDate || !sprintMeta.endDate) {
    return (
      <div className="flex items-center justify-center h-40 text-gray-400 text-sm">
        <span className="material-symbols-outlined mr-2 text-gray-300">event_busy</span>
        Sprint dates not available
      </div>
    );
  }

  const data = buildChartData(meta);
  const start = new Date(meta.startDate as string);
  const end   = new Date(meta.endDate as string);
  const today = new Date();
  const msPerDay = 1000 * 60 * 60 * 24;
  const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / msPerDay));
  const todayDay  = Math.min(totalDays, Math.max(0, Math.round((today.getTime() - start.getTime()) / msPerDay)));

  return (
    <div className="pt-2 pb-1">
      <form className="flex flex-wrap items-end gap-3 mb-3 p-3" style={{ background: '#f4f4f4', border: '1px solid #e0e0e0' }} aria-label="Burndown date range" onSubmit={e => e.preventDefault()}>
        <label className="text-xs" style={{ color: '#525252' }}>
          <span className="block font-semibold uppercase tracking-wider mb-1">Start date</span>
          <input type="date" value={startInput} onChange={e => setStartInput(e.target.value)} className="px-2 py-1.5 text-sm" style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }} />
        </label>
        <label className="text-xs" style={{ color: '#525252' }}>
          <span className="block font-semibold uppercase tracking-wider mb-1">End date</span>
          <input type="date" value={endInput} onChange={e => setEndInput(e.target.value)} className="px-2 py-1.5 text-sm" style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }} />
        </label>
        <button type="button" onClick={() => { setStartInput(defaultStart); setEndInput(defaultEnd); }} disabled={!isCustom} className="px-3 py-1.5 text-sm font-medium disabled:opacity-50" style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }}>Reset</button>
        {validRange && isCustom && <span className="text-xs font-semibold px-2 py-1" style={{ background: 'rgba(15,98,254,0.1)', color: '#0043ce' }}>Custom range</span>}
        {!validRange && <span role="alert" className="text-xs" style={{ color: '#a2191f' }}>Start must be before End.</span>}
      </form>
      <ResponsiveContainer width="100%" height={220}>
        <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis
            dataKey="day"
            label={{ value: 'Sprint Day', position: 'insideBottomRight', offset: -4, fontSize: 11, fill: '#9ca3af' }}
            tick={{ fontSize: 11, fill: '#9ca3af' }}
            tickLine={false}
          />
          <YAxis
            label={{ value: 'Points', angle: -90, position: 'insideLeft', offset: 10, fontSize: 11, fill: '#9ca3af' }}
            tick={{ fontSize: 11, fill: '#9ca3af' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            formatter={(value: number, name: string) => [
              `${value} pts`,
              name === 'ideal' ? 'Ideal Burndown' : 'Actual Remaining'
            ]}
            labelFormatter={(d: number) => `Day ${d}`}
            contentStyle={{ fontSize: 12, borderRadius: 6, border: '1px solid #e5e7eb' }}
          />
          <Legend
            formatter={(value) => value === 'ideal' ? 'Ideal Burndown' : 'Actual Remaining'}
            wrapperStyle={{ fontSize: 12 }}
          />
          {todayDay > 0 && todayDay < totalDays && (
            <ReferenceLine x={todayDay} stroke="#d1d5db" strokeDasharray="4 4"
              label={{ value: 'Today', position: 'top', fontSize: 10, fill: '#9ca3af' }} />
          )}
          <Line
            type="linear"
            dataKey="ideal"
            stroke="#d1d5db"
            strokeDasharray="6 3"
            strokeWidth={2}
            dot={false}
            name="ideal"
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="actual"
            stroke="#F26522"
            strokeWidth={2.5}
            dot={<ActualDot />}
            name="actual"
            connectNulls={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
