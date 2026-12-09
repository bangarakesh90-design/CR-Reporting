import { useState, useEffect, useCallback } from 'react';
import * as api from '../../api';
import type { DoneAssignee } from '../../api';

interface Props {
  projectIds: number[];
  teamSize: number;
  onDoneDataLoaded?: (total: number, assignees: DoneAssignee[], from: string, to: string) => void;
}

// Returns the most recent Thursday (inclusive of today if today is Thursday)
function getDefaultDateRange(): { start: string; end: string } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dow = today.getDay(); // 0=Sun … 6=Sat, Thu=4
  const daysBack = (dow + 3) % 7; // days since last Thursday (0 if today is Thu)
  const endDate = new Date(today);
  endDate.setDate(today.getDate() - daysBack);
  const startDate = new Date(endDate);
  startDate.setDate(endDate.getDate() - 6); // previous Friday
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { start: fmt(startDate), end: fmt(endDate) };
}

export default function DoneSummaryCard({ projectIds, teamSize, onDoneDataLoaded }: Props) {
  const defaults = getDefaultDateRange();
  const [from, setFrom] = useState(defaults.start);
  const [to, setTo] = useState(defaults.end);
  const [data, setData] = useState<DoneAssignee[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedAssignees, setExpandedAssignees] = useState<Set<string>>(new Set());

  const fetch = useCallback(async (f: string, t: string) => {
    if (!f || !t || f > t || projectIds.length === 0) return;
    setLoading(true);
    setError('');
    try {
      // Fetch all projects in parallel and merge by assignee
      const results = await Promise.all(projectIds.map(id => api.getDoneSummary(id, f, t)));
      const mergedMap = new Map<string, DoneAssignee>();
      for (const res of results) {
        for (const a of res.data.assignees) {
          const existing = mergedMap.get(a.displayName);
          if (existing) {
            // The same ticket can come back from more than one project; count it once.
            const known = new Set(existing.tickets.map(t => t.key));
            const added = a.tickets.filter(t => !known.has(t.key));
            existing.count += added.length;
            existing.tickets = [...existing.tickets, ...added];
          } else {
            mergedMap.set(a.displayName, { ...a, tickets: [...a.tickets] });
          }
        }
      }
      const merged = Array.from(mergedMap.values()).sort((a, b) => b.count - a.count);
      // A ticket can be credited to two people (the developer and its current assignee); the total counts it once.
      const mergedTotal = new Set(merged.flatMap(a => a.tickets.map(t => t.key))).size;
      setData(merged);
      setTotal(mergedTotal);
      setExpandedAssignees(new Set()); // collapse all on new fetch
      onDoneDataLoaded?.(mergedTotal, merged, f, t);
    } catch {
      setError('Failed to load done summary');
    } finally {
      setLoading(false);
    }
  }, [projectIds.join(',')]);

  // Load on mount with defaults
  useEffect(() => { fetch(from, to); }, []);  // eslint-disable-line

  function toggleAssignee(name: string) {
    setExpandedAssignees(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  }

  const dateLabel = from && to
    ? `${new Date(from + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${new Date(to + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
    : '';

  return (
    <div className="overflow-hidden" style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
      {/* Header */}
      <div className="px-5 py-4" style={{ borderBottom: '1px solid #e0e0e0' }}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <span className="material-symbols-outlined text-lg" style={{ color: '#24a148' }}>task_alt</span>
            <div>
              <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>Done This Period</h2>
              {dateLabel && <p className="text-xs mt-0.5" style={{ color: '#6f6f6f' }}>{dateLabel}</p>}
            </div>
            {/* Team size badge */}
            {teamSize > 0 && (
              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 font-semibold" title="Team size (configured assignees)" style={{ background: 'rgba(15,98,254,0.1)', color: 'var(--interactive)', borderRadius: 0 }}>
                <span className="material-symbols-outlined leading-none" style={{fontSize:'12px'}}>group</span>
                {teamSize} member{teamSize !== 1 ? 's' : ''}
              </span>
            )}
            {!loading && data.length > 0 && (
              <span className="ml-2 inline-flex items-center gap-1 text-xs px-2 py-0.5 font-semibold" style={{ background: 'rgba(36,161,72,0.1)', color: '#24a148', borderRadius: 0 }}>
                {total} ticket{total !== 1 ? 's' : ''}
              </span>
            )}
          </div>

          {/* Date range controls */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <label className="text-xs font-semibold uppercase" style={{ color: '#525252', letterSpacing: '0.06em' }}>From</label>
              <input
                type="date"
                value={from}
                onChange={e => setFrom(e.target.value)}
                className="px-2 py-1 text-xs"
                style={{ border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', borderRadius: 0, outline: 'none' }}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-xs font-semibold uppercase" style={{ color: '#525252', letterSpacing: '0.06em' }}>To</label>
              <input
                type="date"
                value={to}
                onChange={e => setTo(e.target.value)}
                className="px-2 py-1 text-xs"
                style={{ border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', borderRadius: 0, outline: 'none' }}
              />
            </div>
            <button
              onClick={() => fetch(from, to)}
              disabled={loading || !from || !to || from > to}
              className="flex items-center gap-1.5 px-3 text-white text-xs font-normal transition-colors"
              style={{ background: 'var(--interactive)', minHeight: '32px', borderRadius: 0, border: 'none', cursor: (loading || !from || !to || from > to) ? 'not-allowed' : 'pointer', opacity: (loading || !from || !to || from > to) ? 0.5 : 1 }}
            >
              <span className={`material-symbols-outlined text-sm leading-none ${loading ? 'animate-spin' : ''}`}>
                {loading ? 'refresh' : 'search'}
              </span>
              {loading ? 'Loading…' : 'Apply'}
            </button>
          </div>
        </div>
      </div>

      <p className="px-5 py-2 text-xs" style={{ color: '#6f6f6f', borderBottom: '1px solid #e0e0e0', background: '#fafafa' }}>
        Counts tickets done in the period, plus tickets the person developed (In Progress until Acceptance Testing) that are now Done or in Acceptance Testing with someone else.
      </p>

      {/* Body */}
      {error && (
        <div className="px-5 py-4 text-sm flex items-center gap-2" style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28', color: '#da1e28' }}>
          <span className="material-symbols-outlined text-base">error_outline</span>
          {error}
        </div>
      )}

      {!loading && !error && data.length === 0 && (
        <div className="text-center py-10" style={{ color: '#6f6f6f' }}>
          <span className="material-symbols-outlined text-4xl block mb-2">inbox</span>
          <p className="text-sm">No tickets done or handed to Acceptance Testing in this period</p>
        </div>
      )}

      {!loading && !error && data.length > 0 && (
        <div>
          {data.map(assignee => {
            const isExpanded = expandedAssignees.has(assignee.displayName);
            return (
              <div key={assignee.displayName} style={{ borderBottom: '1px solid #e0e0e0' }}>
                {/* Assignee row */}
                <button
                  className="w-full flex items-center gap-3 px-5 py-3 text-left transition-colors"
                  style={{ background: 'transparent' }}
                  onMouseEnter={e => (e.currentTarget.style.background = '#f4f4f4')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  onClick={() => toggleAssignee(assignee.displayName)}
                >
                  <span
                    className={`material-symbols-outlined text-base transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`}
                    style={{ color: '#6f6f6f' }}
                  >chevron_right</span>

                  {/* Avatar */}
                  <span className="w-7 h-7 text-xs font-semibold flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(15,98,254,0.1)', color: 'var(--interactive)', borderRadius: 0 }}>
                    {assignee.displayName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                  </span>

                  <span className="text-sm font-normal flex-1" style={{ color: '#161616' }}>{assignee.displayName}</span>

                  {/* Count badge */}
                  <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 font-semibold" style={{ background: 'rgba(36,161,72,0.1)', color: '#24a148', borderRadius: 0 }}>
                    <span className="material-symbols-outlined leading-none" style={{ fontSize: '12px' }}>check_circle</span>
                    {assignee.count} ticket{assignee.count !== 1 ? 's' : ''}
                  </span>
                </button>

                {/* Ticket list */}
                {isExpanded && (
                  <div style={{ borderTop: '1px solid #e0e0e0', background: '#f4f4f4' }}>
                    <table className="w-full text-left">
                      <tbody>
                        {assignee.tickets.map(ticket => (
                          <tr key={ticket.key} style={{ borderBottom: '1px solid #e0e0e0' }}
                            className="transition-colors"
                            onMouseEnter={e => ((e.currentTarget as HTMLElement).style.background = '#edf5ff')}
                            onMouseLeave={e => ((e.currentTarget as HTMLElement).style.background = 'transparent')}
                          >
                            <td className="pl-14 py-2 pr-3 w-28 whitespace-nowrap" style={{ fontSize: '12px', fontFamily: 'IBM Plex Mono, Consolas, monospace', color: 'var(--interactive)', fontWeight: 600 }}>
                              {ticket.key}
                            </td>
                            <td className="py-2 pr-4 text-sm truncate max-w-[13rem] sm:max-w-xs" style={{ color: '#525252' }} title={ticket.summary}>
                              {ticket.summary}
                            </td>
                            <td className="py-2 pr-3 whitespace-nowrap" style={{ fontSize: '12px' }}>
                              {ticket.source === 'development' && (
                                <span
                                  className="inline-block px-2 py-0.5 font-semibold"
                                  title={`Developed by ${assignee.displayName} (In Progress until Acceptance Testing). Now ${ticket.status || 'with'}${ticket.currentAssignee ? `, assigned to ${ticket.currentAssignee}` : ''}.`}
                                  style={{ background: 'rgba(15,98,254,0.1)', color: '#0043ce' }}
                                >
                                  Dev · {ticket.status || 'handed over'}
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-5 whitespace-nowrap text-right" style={{ fontSize: '12px', color: '#6f6f6f' }}
                              title={ticket.source === 'development' ? 'Date it went to Acceptance Testing' : 'Date resolved'}
                            >
                              {(() => {
                                const date = ticket.source === 'development' && ticket.acceptedOn ? ticket.acceptedOn : ticket.resolvedOn;
                                return date ? new Date(date + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—';
                              })()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
