import { useEffect, useRef } from 'react';
import type { JiraWorkItem } from '../../types';

interface Props {
  items: JiraWorkItem[];
  onClose: () => void;
}

const DONE = new Set(['done', 'closed', 'resolved', 'complete', 'completed']);
const IN_PROGRESS = new Set(['in progress', 'in review', 'code review']);

function cycleDays(item: JiraWorkItem): { days: number; state: 'done' | 'active' | 'waiting' } {
  const s = item.status.toLowerCase();
  if (DONE.has(s)) {
    if (item.resolutionDate && item.createdDate) {
      const ms = new Date(item.resolutionDate).getTime() - new Date(item.createdDate).getTime();
      return { days: Math.max(0, Math.round(ms / 86400000)), state: 'done' };
    }
    if (item.createdDate) {
      const ms = Date.now() - new Date(item.createdDate).getTime();
      return { days: Math.max(0, Math.round(ms / 86400000)), state: 'done' };
    }
  }
  if (IN_PROGRESS.has(s) && item.createdDate) {
    const ms = Date.now() - new Date(item.createdDate).getTime();
    return { days: Math.max(0, Math.round(ms / 86400000)), state: 'active' };
  }
  return { days: 0, state: 'waiting' };
}

function CycleBar({ days, maxDays, state }: { days: number; maxDays: number; state: 'done' | 'active' | 'waiting' }) {
  if (state === 'waiting') return <span className="text-gray-300 text-xs">—</span>;
  const pct = maxDays > 0 ? Math.min(100, Math.round((days / maxDays) * 100)) : 0;
  const color = state === 'done'
    ? (days <= 3 ? '#16a34a' : days <= 7 ? '#d97706' : '#dc2626')
    : '#F26522';
  return (
    <div className="flex items-center gap-2">
      <div className="w-20 h-2 bg-gray-100 rounded-full overflow-hidden flex-shrink-0">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

function StateBadge({ state }: { state: 'done' | 'active' | 'waiting' }) {
  if (state === 'done')    return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-green-50 text-green-700 whitespace-nowrap">Done</span>;
  if (state === 'active')  return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-orange-50 text-orange-600 whitespace-nowrap">In Progress</span>;
  return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-400 whitespace-nowrap">Not Started</span>;
}

export default function CycleTimePopup({ items, onClose }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  const rows = items
    .map(item => ({ item, ...cycleDays(item) }))
    .sort((a, b) => {
      if (a.state === b.state) return b.days - a.days;
      const rank = { done: 0, active: 1, waiting: 2 };
      return rank[a.state] - rank[b.state];
    });

  const maxDays = Math.max(1, ...rows.map(r => r.days));

  // Avg cycle time per assignee
  const assigneeAvg = new Map<string, { total: number; count: number }>();
  for (const { item, days, state } of rows) {
    if (state === 'waiting') continue;
    if (!assigneeAvg.has(item.assignee)) assigneeAvg.set(item.assignee, { total: 0, count: 0 });
    const e = assigneeAvg.get(item.assignee)!;
    e.total += days; e.count++;
  }
  const avgRows = [...assigneeAvg.entries()]
    .map(([name, v]) => ({ name, avg: Math.round(v.total / v.count) }))
    .sort((a, b) => b.avg - a.avg);

  const doneCount   = rows.filter(r => r.state === 'done').length;
  const activeCount = rows.filter(r => r.state === 'active').length;

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-6">
      <div
        ref={panelRef}
        className="bg-white rounded-xl shadow-2xl flex flex-col"
        style={{ width: 'min(780px, 95vw)', maxHeight: '85vh' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-primary text-xl">timer</span>
            <div>
              <h2 className="text-sm font-semibold text-gray-900">Cycle Time — Active Sprint</h2>
              <p className="text-xs text-gray-400 mt-0.5">Days from ticket creation to resolution</p>
            </div>
          </div>
          <div className="flex items-center gap-4 mr-4">
            <div className="flex items-center gap-1.5 text-xs text-gray-500">
              <span className="w-2.5 h-2.5 rounded-full bg-green-500 inline-block"></span>
              {doneCount} done
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-500">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-400 inline-block"></span>
              {activeCount} active
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-500">
              <span className="w-2.5 h-2.5 rounded-full bg-gray-200 inline-block"></span>
              {rows.length - doneCount - activeCount} waiting
            </div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded hover:bg-gray-100">
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Table — scrollable */}
        <div className="overflow-y-auto flex-1 min-h-0">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-gray-50 z-10">
              <tr>
                <th className="px-4 py-2.5 text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-100">Ticket</th>
                <th className="px-4 py-2.5 text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-100" style={{maxWidth:'220px'}}>Summary</th>
                <th className="px-4 py-2.5 text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-100">Assignee</th>
                <th className="px-4 py-2.5 text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-100">Status</th>
                <th className="px-4 py-2.5 text-center text-[10px] font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-100">Days</th>
                <th className="px-4 py-2.5 text-left text-[10px] font-semibold text-gray-500 uppercase tracking-wider border-b border-gray-100 w-28">Progress</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ item, days, state }, i) => (
                <tr
                  key={item.id}
                  className={`border-b border-gray-50 hover:bg-orange-50/30 transition-colors ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'}`}
                >
                  <td className="px-4 py-2.5">
                    <span className="font-mono text-[11px] font-bold text-primary">{item.key}</span>
                  </td>
                  <td className="px-4 py-2.5" style={{maxWidth:'220px'}}>
                    <span className="text-gray-700 text-xs line-clamp-2 leading-snug" title={item.summary}>{item.summary}</span>
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span className="text-gray-700">{item.assignee}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <StateBadge state={state} />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    {state === 'waiting'
                      ? <span className="text-gray-300">—</span>
                      : <span className={`font-bold text-sm ${
                          days <= 3 ? 'text-green-600' : days <= 7 ? 'text-amber-600' : 'text-red-600'
                        }`}>{days}</span>
                    }
                  </td>
                  <td className="px-4 py-2.5">
                    <CycleBar days={days} maxDays={maxDays} state={state} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer — avg per assignee */}
        {avgRows.length > 0 && (
          <div className="flex-shrink-0 border-t border-gray-100 px-5 py-3 bg-gray-50 rounded-b-xl">
            <div className="flex items-center gap-4 flex-wrap">
              <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Avg cycle time by assignee:</span>
              {avgRows.map(({ name, avg }) => (
                <span key={name} className="flex items-center gap-1.5 text-xs">
                  <span className="text-gray-600 font-medium">{name}</span>
                  <span className={`font-bold ${avg <= 3 ? 'text-green-600' : avg <= 7 ? 'text-amber-600' : 'text-red-600'}`}>
                    {avg}d
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

