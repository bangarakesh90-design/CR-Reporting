import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import type { JiraWorkItem } from '../../types';
import { buildCycleTimeReport, formatDays, isDefaultCycleStatus, statusKey } from '../../utils/cycleTimeReport';
import type { CycleLevel, CycleScope } from '../../utils/cycleTimeReport';
import { CYCLE_BAND_COLORS, CYCLE_FAST_MAX_DAYS, CYCLE_SLOW_MIN_DAYS } from '../../utils/prMergeMetrics';

interface Props {
  items: JiraWorkItem[];
  projectName: string;
  sourceLabel: string;
  onClose: () => void;
}

const LEVELS: Record<CycleLevel, { label: string; bg: string; color: string; accent: string }> = {
  poor: { label: 'Poor', bg: 'rgba(250,77,86,0.14)', color: '#a2191f', accent: '#fa4d56' },
  watch: { label: 'Watch', bg: 'rgba(241,194,27,0.22)', color: '#684e00', accent: '#f1c21b' },
  good: { label: 'Good', bg: 'rgba(36,161,72,0.14)', color: '#0e6027', accent: '#24a148' },
};

const SCOPES: Array<{ key: CycleScope; label: string }> = [
  { key: 'all', label: 'All tickets' },
  { key: 'ongoing', label: 'In progress now' },
  { key: 'completed', label: 'Completed' },
];

const personKey = (name: string | null | undefined) => (name?.trim() || 'Unassigned').toLowerCase();

// Who is left out of the report is remembered per project in this browser.
function readExcluded(storageKey: string): Set<string> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey) || '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

// The statuses used for the calculation are remembered per project; null means "use the defaults".
function readStatuses(storageKey: string): Set<string> | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : null;
  } catch {
    return null;
  }
}

export default function CycleTimeReportModal({ items, projectName, sourceLabel, onClose }: Props) {
  const [scope, setScope] = useState<CycleScope>('all');
  const [sinceDays, setSinceDays] = useState<number | null>(30);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const peopleRef = useRef<HTMLDivElement>(null);
  const storageKey = `cr-cycle-report-excluded:${projectName}`;
  const [excluded, setExcluded] = useState<Set<string>>(() => readExcluded(storageKey));
  const [peopleOpen, setPeopleOpen] = useState(false);
  const statusStorageKey = `cr-cycle-report-statuses:${projectName}`;
  const [chosenStatuses, setChosenStatuses] = useState<Set<string> | null>(() => readStatuses(statusStorageKey));
  const [statusOpen, setStatusOpen] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);

  // Every status that appears on a ticket with a start date, so the list only offers statuses that can matter.
  const statusOptions = useMemo(() => {
    const map = new Map<string, { key: string; name: string; tickets: number }>();
    for (const item of items) {
      if (!item.inProgressDate || !item.status) continue;
      const key = statusKey(item.status);
      const entry = map.get(key) ?? { key, name: item.status.trim(), tickets: 0 };
      entry.tickets += 1;
      map.set(key, entry);
    }
    return [...map.values()].sort((a, b) => Number(isDefaultCycleStatus(b.name)) - Number(isDefaultCycleStatus(a.name)) || a.name.localeCompare(b.name));
  }, [items]);
  const defaultStatuses = useMemo(() => new Set(statusOptions.filter(o => isDefaultCycleStatus(o.name)).map(o => o.key)), [statusOptions]);
  const activeStatuses = chosenStatuses ?? defaultStatuses;
  const usingDefaultStatuses = chosenStatuses === null;
  const activeStatusNames = statusOptions.filter(o => activeStatuses.has(o.key)).map(o => o.name);

  function updateStatuses(next: Set<string> | null) {
    setChosenStatuses(next);
    setExpanded(null);
    try {
      if (next === null) window.localStorage.removeItem(statusStorageKey);
      else window.localStorage.setItem(statusStorageKey, JSON.stringify([...next]));
    } catch { /* storage unavailable: the choice just won't persist */ }
  }
  function toggleStatus(key: string) {
    const next = new Set(activeStatuses);
    if (next.has(key)) next.delete(key); else next.add(key);
    updateStatuses(next);
  }

  // Everyone who has at least one measurable ticket, regardless of the current filters.
  const everyone = useMemo(() => buildCycleTimeReport(items, 'all', new Date(), null, activeStatuses).rows
    .map(row => ({ key: personKey(row.assignee), name: row.assignee, tickets: row.count }))
    .sort((a, b) => a.name.localeCompare(b.name)), [items, activeStatuses]);
  const includedItems = useMemo(() => excluded.size === 0 ? items : items.filter(item => !excluded.has(personKey(item.assignee))), [items, excluded]);
  const excludedCount = everyone.filter(p => excluded.has(p.key)).length;

  function updateExcluded(next: Set<string>) {
    setExcluded(next);
    setExpanded(null);
    try { window.localStorage.setItem(storageKey, JSON.stringify([...next])); } catch { /* storage unavailable: setting just won't persist */ }
  }
  function togglePerson(key: string) {
    const next = new Set(excluded);
    if (next.has(key)) next.delete(key); else next.add(key);
    updateExcluded(next);
  }

  useEffect(() => {
    if (!peopleOpen && !statusOpen) return;
    const onDown = (e: MouseEvent) => {
      if (peopleOpen && peopleRef.current && !peopleRef.current.contains(e.target as Node)) setPeopleOpen(false);
      if (statusOpen && statusRef.current && !statusRef.current.contains(e.target as Node)) setStatusOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [peopleOpen, statusOpen]);

  const report = useMemo(() => buildCycleTimeReport(includedItems, scope, new Date(), sinceDays, activeStatuses), [includedItems, scope, sinceDays, activeStatuses]);
  const { rows, summary, slowestTickets } = report;
  const maxAvg = Math.max(CYCLE_SLOW_MIN_DAYS * 2, ...rows.map(r => r.avgDays));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (peopleOpen || statusOpen) { setPeopleOpen(false); setStatusOpen(false); } else onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, peopleOpen, statusOpen]);

  // PNG of the top part only: title, summary cards and the full ranking (worst to best).
  // The expanded ticket lists and the slowest-tickets section sit outside it or are marked no-export.
  async function exportPng() {
    const node = exportRef.current;
    if (!node) return;
    setExporting(true);
    const holder = document.createElement('div');
    try {
      // Render an off-screen copy at the report's full size: the table scrolls sideways inside the modal and the
      // modal body scrolls vertically, so the live element is smaller than its content.
      let width = node.scrollWidth;
      node.querySelectorAll<HTMLElement>('[data-export-clip]').forEach(el => { width = Math.max(width, el.scrollWidth + 32); });
      width = Math.ceil(width);

      const clone = node.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.no-export').forEach(el => el.remove());
      clone.querySelectorAll<HTMLElement>('[data-export-clip]').forEach(el => { el.style.overflow = 'visible'; });
      clone.style.width = `${width}px`;
      holder.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;background:#ffffff;pointer-events:none;`;
      holder.appendChild(clone);
      document.body.appendChild(holder);

      // The browser draws the copy itself (not a canvas re-implementation), so fonts, icons and alignment match the screen.
      if (document.fonts?.ready) await document.fonts.ready;
      const dataUrl = await toPng(clone, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true });
      const link = document.createElement('a');
      link.download = `${projectName.replace(/\s+/g, '_')}_cycle_time_${new Date().toISOString().slice(0, 10)}.png`;
      link.href = dataUrl;
      link.click();
    } finally {
      holder.remove();
      setExporting(false);
    }
  }

  const periodLabel = sinceDays === null ? 'all time' : `last ${sinceDays} days`;
  const scopeLabel = SCOPES.find(x => x.key === scope)!.label;

  const th = { fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase' as const, letterSpacing: '0.08em' };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(22,22,22,0.45)' }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cycle-report-title"
        className="w-full max-w-6xl max-h-[92vh] overflow-hidden flex flex-col"
        style={{ background: '#ffffff', border: '1px solid #e0e0e0' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4" style={{ borderBottom: '1px solid #e0e0e0' }}>
          <div>
            <h2 id="cycle-report-title" className="text-base font-semibold" style={{ color: '#161616' }}>Cycle Time Report</h2>
            <p className="text-xs mt-1" style={{ color: '#6f6f6f' }}>{projectName} · {sourceLabel} · In Progress to Done (or to today while still open)</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportPng}
              disabled={exporting || summary.tickets === 0}
              title="Download the summary and the full ranking as a PNG"
              className="flex items-center gap-2 px-3 text-sm disabled:opacity-50"
              style={{ height: 32, border: '1px solid var(--interactive)', color: 'var(--interactive)', background: '#ffffff' }}
            >
              <span className={`material-symbols-outlined text-base ${exporting ? 'animate-spin' : ''}`}>{exporting ? 'progress_activity' : 'image'}</span>
              {exporting ? 'Exporting…' : 'Export PNG'}
            </button>
            <button type="button" onClick={onClose} aria-label="Close report" className="flex items-center justify-center" style={{ width: 32, height: 32, border: '1px solid #e0e0e0', color: '#525252' }}>
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
        </div>

        <div className="px-6 py-4 space-y-5 overflow-y-auto">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Ticket scope">
            {SCOPES.map(s => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={scope === s.key}
                onClick={() => { setScope(s.key); setExpanded(null); }}
                className="px-3 py-1.5 text-sm font-medium"
                style={{
                  border: scope === s.key ? '1px solid var(--interactive)' : '1px solid #e0e0e0',
                  background: scope === s.key ? 'rgba(15,98,254,0.08)' : '#ffffff',
                  color: scope === s.key ? 'var(--interactive)' : '#525252',
                }}
              >
                {s.label}
              </button>
            ))}
            <label className="flex items-center gap-2 text-sm ml-2" style={{ color: '#525252' }}>
              Completed in
              <select
                value={sinceDays === null ? 'all' : String(sinceDays)}
                onChange={e => { setSinceDays(e.target.value === 'all' ? null : Number(e.target.value)); setExpanded(null); }}
                className="px-2 py-1 text-sm"
                style={{ border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', outline: 'none' }}
              >
                <option value="14">last 14 days</option>
                <option value="30">last 30 days</option>
                <option value="90">last 90 days</option>
                <option value="all">all time</option>
              </select>
            </label>

            <div className="relative ml-2" ref={statusRef}>
              <button
                type="button"
                onClick={() => { setStatusOpen(v => !v); setPeopleOpen(false); }}
                aria-expanded={statusOpen}
                aria-haspopup="true"
                className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium"
                style={{
                  border: usingDefaultStatuses ? '1px solid #e0e0e0' : '1px solid var(--interactive)',
                  background: usingDefaultStatuses ? '#ffffff' : 'rgba(15,98,254,0.08)',
                  color: usingDefaultStatuses ? '#525252' : 'var(--interactive)',
                }}
              >
                <span className="material-symbols-outlined text-base">tune</span>
                Statuses ({activeStatusNames.length} of {statusOptions.length})
                <span className="material-symbols-outlined text-base">{statusOpen ? 'expand_less' : 'expand_more'}</span>
              </button>
              {statusOpen && (
                <div className="absolute left-0 mt-1 z-10 w-80" style={{ background: '#ffffff', border: '1px solid #c6c6c6', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}>
                  <div className="flex items-center justify-between px-3 py-2" style={{ borderBottom: '1px solid #e0e0e0' }}>
                    <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#525252' }}>Statuses used for cycle time</span>
                    <span className="flex gap-3 text-xs">
                      <button type="button" onClick={() => updateStatuses(new Set(statusOptions.map(o => o.key)))} style={{ color: 'var(--interactive)' }}>All</button>
                      <button type="button" onClick={() => updateStatuses(new Set())} style={{ color: 'var(--interactive)' }}>None</button>
                      <button type="button" onClick={() => updateStatuses(null)} disabled={usingDefaultStatuses} style={{ color: 'var(--interactive)', opacity: usingDefaultStatuses ? 0.4 : 1 }}>Default</button>
                    </span>
                  </div>
                  <ul className="max-h-72 overflow-y-auto py-1">
                    {statusOptions.map(option => (
                      <li key={option.key}>
                        <label className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-gray-50" style={{ color: '#161616' }}>
                          <input type="checkbox" checked={activeStatuses.has(option.key)} onChange={() => toggleStatus(option.key)} />
                          <span className="flex-1 truncate" title={option.name}>{option.name}</span>
                          <span className="text-xs" style={{ color: '#6f6f6f' }}>{option.tickets}</span>
                        </label>
                      </li>
                    ))}
                    {statusOptions.length === 0 && <li className="px-3 py-3 text-sm" style={{ color: '#6f6f6f' }}>No tickets with an In Progress date.</li>}
                  </ul>
                  <p className="px-3 py-2 text-xs" style={{ color: '#6f6f6f', borderTop: '1px solid #e0e0e0' }}>
                    Selected statuses are counted. Done-like statuses (or any status with a resolution date) stop the clock at the resolution date; the rest run to today. Default: Done, In Progress, In Review. Saved for this project in this browser.
                  </p>
                </div>
              )}
            </div>

            <div className="relative ml-2" ref={peopleRef}>
              <button
                type="button"
                onClick={() => { setPeopleOpen(v => !v); setStatusOpen(false); }}
                aria-expanded={peopleOpen}
                aria-haspopup="true"
                className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium"
                style={{
                  border: excludedCount ? '1px solid #f1c21b' : '1px solid #e0e0e0',
                  background: excludedCount ? 'rgba(241,194,27,0.15)' : '#ffffff',
                  color: excludedCount ? '#684e00' : '#525252',
                }}
              >
                <span className="material-symbols-outlined text-base">group</span>
                People ({everyone.length - excludedCount} of {everyone.length})
                <span className="material-symbols-outlined text-base">{peopleOpen ? 'expand_less' : 'expand_more'}</span>
              </button>
              {peopleOpen && (
                <div className="absolute left-0 mt-1 z-10 w-72" style={{ background: '#ffffff', border: '1px solid #c6c6c6', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}>
                  <div className="flex items-center justify-between px-3 py-2" style={{ borderBottom: '1px solid #e0e0e0' }}>
                    <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#525252' }}>Include in report</span>
                    <span className="flex gap-3 text-xs">
                      <button type="button" onClick={() => updateExcluded(new Set())} style={{ color: 'var(--interactive)' }}>All</button>
                      <button type="button" onClick={() => updateExcluded(new Set(everyone.map(p => p.key)))} style={{ color: 'var(--interactive)' }}>None</button>
                    </span>
                  </div>
                  <ul className="max-h-72 overflow-y-auto py-1">
                    {everyone.map(person => (
                      <li key={person.key}>
                        <label className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-gray-50" style={{ color: '#161616' }}>
                          <input type="checkbox" checked={!excluded.has(person.key)} onChange={() => togglePerson(person.key)} />
                          <span className="flex-1 truncate" title={person.name}>{person.name}</span>
                          <span className="text-xs" style={{ color: '#6f6f6f' }}>{person.tickets}</span>
                        </label>
                      </li>
                    ))}
                    {everyone.length === 0 && <li className="px-3 py-3 text-sm" style={{ color: '#6f6f6f' }}>No measurable tickets.</li>}
                  </ul>
                  <p className="px-3 py-2 text-xs" style={{ color: '#6f6f6f', borderTop: '1px solid #e0e0e0' }}>Saved for this project in this browser. Ticket counts are all-time.</p>
                </div>
              )}
            </div>
          </div>

          {summary.tickets === 0 ? (
            <div className="p-8 text-center text-sm" style={{ background: '#f4f4f4', color: '#6f6f6f' }}>
              {everyone.length > 0 && excludedCount === everyone.length ? 'Everyone is excluded: choose people under People.' : `No measurable tickets${scope === 'all' ? '' : ' for this view'}.`} A ticket needs an In Progress date to have a cycle time.
            </div>
          ) : (
            <>
              <div ref={exportRef} data-export-root className="space-y-4 p-4" style={{ background: '#ffffff' }}>
              <div>
                <h3 className="text-base font-semibold" style={{ color: '#161616' }}>Cycle Time Report · {projectName}</h3>
                <p className="text-xs mt-1" style={{ color: '#6f6f6f' }}>
                  {sourceLabel} · {scopeLabel}, completed in {periodLabel} · generated {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · ranked worst to best{usingDefaultStatuses ? '' : ` · statuses: ${activeStatusNames.join(', ') || 'none'}`}{excludedCount > 0 ? ` · ${everyone.length - excludedCount} of ${everyone.length} people` : ''}
                </p>
              </div>
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                {[
                  { label: 'Tickets measured', value: String(summary.tickets), sub: `${summary.people} people` },
                  { label: 'Average / median', value: `${formatDays(summary.avgDays)} / ${formatDays(summary.medianDays)}`, sub: 'In Progress to done' },
                  { label: `Slow tickets (>${CYCLE_SLOW_MIN_DAYS}d)`, value: `${summary.slowTickets}`, sub: `${Math.round(summary.slowPct ?? 0)}% of tickets`, bad: summary.slowTickets > 0 },
                  { label: 'Needs attention', value: summary.worst ? summary.worst.assignee : 'Nobody', sub: summary.worst ? `avg ${formatDays(summary.worst.avgDays)}, ${summary.worst.slow} slow` : 'Everyone is within target', bad: !!summary.worst },
                ].map(card => (
                  <div key={card.label} className="p-4" style={{ background: card.bad ? '#fff1f1' : '#ffffff', border: '1px solid #e0e0e0', boxShadow: card.bad ? 'inset 0 4px 0 #fa4d56' : undefined }}>
                    <span className="block text-xs font-semibold uppercase tracking-wider" style={{ color: '#525252' }}>{card.label}</span>
                    <strong className="block text-xl font-semibold mt-2 truncate" title={card.value} style={{ color: card.bad ? '#a2191f' : 'var(--interactive)' }}>{card.value}</strong>
                    <span className="block text-xs mt-1" style={{ color: '#6f6f6f' }}>{card.sub}</span>
                  </div>
                ))}
              </div>

              <div style={{ border: '1px solid #e0e0e0' }} className="overflow-x-auto" data-export-clip>
                <table className="w-full text-left text-sm" style={{ borderCollapse: 'collapse', minWidth: 860 }}>
                  <thead style={{ background: '#f4f4f4' }}>
                    <tr>
                      <th className="pl-4 pr-1 py-3" style={th}>#</th>
                      <th className="px-3 py-3" style={th}>Assignee</th>
                      <th className="px-3 py-3" style={th}>Rating</th>
                      <th className="px-3 py-3" style={th}>Tickets</th>
                      <th className="px-3 py-3" style={th}>Average</th>
                      <th className="px-3 py-3" style={th}>Median</th>
                      <th className="px-3 py-3" style={th}>Worst</th>
                      <th className="px-3 py-3" style={th} title="Tickets by cycle time band">Fast / Mid / Slow</th>
                      <th className="px-3 py-3" style={th} title={`Total days beyond ${CYCLE_SLOW_MIN_DAYS} days, summed over their tickets`}>Days over {CYCLE_SLOW_MIN_DAYS}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => {
                      const lv = LEVELS[row.level];
                      const open = expanded === row.assignee;
                      return (
                        <Fragment key={row.assignee}>
                          <tr
                            onClick={() => setExpanded(open ? null : row.assignee)}
                            className="cursor-pointer"
                            aria-expanded={open}
                            style={{ borderTop: '1px solid #e0e0e0', background: open ? '#edf5ff' : undefined, boxShadow: `inset 4px 0 0 ${lv.accent}` }}
                          >
                            <td className="pl-4 pr-1 py-3 font-semibold" style={{ color: '#6f6f6f' }}>{index + 1}</td>
                            <td className="px-3 py-3 font-medium" style={{ color: '#161616' }}>
                              <span className="inline-flex items-center gap-2">
                                <span className="material-symbols-outlined" style={{ fontSize: 18, color: '#6f6f6f' }}>{open ? 'expand_more' : 'chevron_right'}</span>
                                {row.assignee}
                              </span>
                            </td>
                            <td className="px-3 py-3"><span className="px-2 py-1 text-xs font-semibold" style={{ background: lv.bg, color: lv.color }}>{lv.label}</span></td>
                            <td className="px-3 py-3">{row.count}{row.ongoingCount > 0 && <span className="text-xs" style={{ color: '#6f6f6f' }}> ({row.ongoingCount} open)</span>}</td>
                            <td className="px-3 py-3" style={{ minWidth: 150 }}>
                              <div className="flex items-center gap-2">
                                <div aria-hidden="true" style={{ width: 120, flexShrink: 0, height: 8, background: '#e0e0e0' }}>
                                  <div style={{ width: `${Math.min(100, (row.avgDays / maxAvg) * 100)}%`, height: '100%', background: lv.accent }} />
                                </div>
                                <strong style={{ color: lv.color, minWidth: 56 }}>{formatDays(row.avgDays)}</strong>
                              </div>
                            </td>
                            <td className="px-3 py-3">{formatDays(row.medianDays)}</td>
                            <td className="px-3 py-3 font-semibold" style={{ color: row.maxDays > CYCLE_SLOW_MIN_DAYS ? '#a2191f' : '#161616' }}>{formatDays(row.maxDays)}</td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <span style={{ color: CYCLE_BAND_COLORS.fast.text }}>{row.fast}</span> / <span style={{ color: CYCLE_BAND_COLORS.medium.text }}>{row.medium}</span> / <strong style={{ color: row.slow ? CYCLE_BAND_COLORS.slow.text : '#6f6f6f' }}>{row.slow}</strong>
                              <span className="text-xs" style={{ color: '#6f6f6f' }}> ({Math.round(row.slowPct)}% slow)</span>
                            </td>
                            <td className="px-3 py-3 font-semibold" style={{ color: row.excessDays > 0 ? '#a2191f' : '#6f6f6f' }}>{row.excessDays > 0 ? `+${formatDays(row.excessDays)}` : '—'}</td>
                          </tr>
                          {open && (
                            <tr className="no-export">
                              <td colSpan={9} className="p-0" style={{ background: '#f4f4f4' }}>
                                <TicketList tickets={row.tickets} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ul className="flex flex-wrap gap-4 text-xs" aria-label="Colour legend" style={{ color: '#525252' }}>
                {([['fast', `${CYCLE_FAST_MAX_DAYS}d or less`], ['medium', `over ${CYCLE_FAST_MAX_DAYS} to ${CYCLE_SLOW_MIN_DAYS}d`], ['slow', `over ${CYCLE_SLOW_MIN_DAYS}d`]] as const).map(([b, label]) => (
                  <li key={b} className="inline-flex items-center gap-2">
                    <span aria-hidden="true" style={{ width: 10, height: 10, background: CYCLE_BAND_COLORS[b].accent }} />{label}
                  </li>
                ))}
                <li>Rating by average: Poor over {CYCLE_SLOW_MIN_DAYS}d · Watch over {CYCLE_FAST_MAX_DAYS}d · Good otherwise</li>
              </ul>
              </div>

              <div>
                <h3 className="text-sm font-semibold mb-2" style={{ color: '#161616' }}>Slowest tickets</h3>
                <div style={{ border: '1px solid #e0e0e0' }}>
                  <TicketList tickets={slowestTickets} showAssignee />
                </div>
              </div>
            </>
          )}

          <p className="text-xs" style={{ color: '#6f6f6f' }}>
            Open tickets are always included; completed ones follow the period filter. {usingDefaultStatuses ? 'Counted statuses: Done, In Progress and In Review (default).' : `Counted statuses: ${activeStatusNames.join(', ') || 'none'}.`} Tickets also need an In Progress date; every other status is ignored
            {report.skipped > 0 ? ` (${report.skipped} of ${includedItems.length} tickets not measured)` : ''}.
            Rating is by average: Poor over {CYCLE_SLOW_MIN_DAYS} days, Watch over {CYCLE_FAST_MAX_DAYS} days, otherwise Good.
            &quot;Days over {CYCLE_SLOW_MIN_DAYS}&quot; adds up how far each ticket ran past {CYCLE_SLOW_MIN_DAYS} days, which shows how bad it is, not just how often.
          </p>
        </div>
      </div>
    </div>
  );
}

function TicketList({ tickets, showAssignee = false }: { tickets: ReturnType<typeof buildCycleTimeReport>['slowestTickets']; showAssignee?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm" style={{ borderCollapse: 'collapse', minWidth: 640 }}>
        <tbody>
          {tickets.map(({ item, days, ongoing, band }) => (
            <tr key={`${item._projectId ?? ''}-${item.key}`} style={{ borderTop: '1px solid #e0e0e0', background: CYCLE_BAND_COLORS[band].row, boxShadow: `inset 4px 0 0 ${CYCLE_BAND_COLORS[band].accent}` }}>
              <td className="pl-6 pr-3 py-2 whitespace-nowrap font-semibold" style={{ fontFamily: 'IBM Plex Mono, Consolas, monospace', fontSize: 12, color: 'var(--interactive)' }}>{item.key}</td>
              <td className="px-3 py-2" style={{ color: '#161616', maxWidth: 420 }}><span className="block truncate" title={item.summary}>{item.summary}</span></td>
              {showAssignee && <td className="px-3 py-2 whitespace-nowrap" style={{ color: '#525252' }}>{item.assignee || 'Unassigned'}</td>}
              <td className="px-3 py-2 whitespace-nowrap text-xs" style={{ color: '#525252' }}>{item.status}{ongoing ? ' · open' : ''}</td>
              <td className="px-3 py-2 pr-6 whitespace-nowrap text-right font-semibold" style={{ color: CYCLE_BAND_COLORS[band].text }}>{formatDays(days)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
