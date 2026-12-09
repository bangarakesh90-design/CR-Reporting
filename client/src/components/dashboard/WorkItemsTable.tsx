import { useState, useMemo, useEffect } from 'react';
import type React from 'react';
import type { JiraWorkItem } from '../../types';
import { CYCLE_BAND_COLORS, getCycleTimeBand } from '../../utils/prMergeMetrics';

interface Props {
  items: JiraWorkItem[];
  showSpillover?: boolean;
  showEta?: boolean;
  etaStorageKey?: string;
}

type SortKey = 'key' | 'summary' | 'issueType' | 'status' | 'assignee' | 'startDate' | 'eta' | 'cycleTime' | 'timeTracking' | 'priority' | 'storyPoints' | 'spillover';
type SortDir = 'asc' | 'desc';
type EtaMap = Record<string, string>;

const DEFAULT_ETA_STORAGE_KEY = 'cr-dashboard-eta';

const STATUS_ORDER: Record<string, number> = {
  'code review': 0, 'in review': 0,
  'in progress': 1,
  'to do': 2, 'open': 2,
  'done': 3, 'closed': 4, 'resolved': 5,
};
function statusRank(s: string) { return STATUS_ORDER[s.toLowerCase()] ?? 99; }

const PRIORITY_ORDER: Record<string, number> = {
  'show stopper': 0, 'highest': 1, 'critical': 1,
  'priority 1': 2, 'high': 3,
  'priority 2': 4, 'medium': 5,
  'priority 3': 6, 'low': 7,
  'priority 4': 8, 'lowest': 9, 'trivial': 9,
  'unassigned': 99,
};
function priorityRank(p: string) {
  const k = p.toLowerCase();
  if (PRIORITY_ORDER[k] !== undefined) return PRIORITY_ORDER[k];
  if (k.includes('1')) return 2;
  if (k.includes('2')) return 4;
  if (k.includes('3')) return 6;
  if (k.includes('4')) return 8;
  return 50;
}

const STATUS_STYLES: Record<string, React.CSSProperties> = {
  'in progress': { background: 'rgba(241,194,27,0.15)', color: '#684e00' },
  'to do': { background: '#e0e0e0', color: '#525252' },
  'done': { background: 'rgba(36,161,72,0.15)', color: '#0e6027' },
  'blocked': { background: 'rgba(218,30,40,0.15)', color: '#a2191f' },
  'closed': { background: 'rgba(36,161,72,0.15)', color: '#0e6027' },
  'resolved': { background: 'rgba(36,161,72,0.15)', color: '#0e6027' },
  'code review': { background: 'rgba(15,98,254,0.12)', color: '#0043ce' },
  'in review': { background: 'rgba(15,98,254,0.12)', color: '#0043ce' },
};
function statusStyle(s: string): React.CSSProperties {
  return STATUS_STYLES[s.toLowerCase()] || { background: '#e0e0e0', color: '#525252' };
}

const CODE_REVIEW_STATUSES = ['code review', 'in review'];
function isCodeReviewStatus(s: string) { return CODE_REVIEW_STATUSES.includes(s.toLowerCase()); }

function calcDaysInCodeReview(enteredDate: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(enteredDate).getTime()) / 86_400_000));
}

function codeReviewDayBadgeStyle(days: number): React.CSSProperties {
  if (days >= 8) return { background: 'rgba(218,30,40,0.12)', color: '#a2191f', borderRadius: 0 };
  if (days >= 4) return { background: 'rgba(241,194,27,0.2)', color: '#684e00', borderRadius: 0 };
  return { background: 'rgba(241,194,27,0.1)', color: '#684e00', borderRadius: 0 };
}

function calcCycleTimeDays(item: JiraWorkItem): number {
  const startTs = (item.cycleStartDate ?? item.inProgressDate)
    ? new Date((item.cycleStartDate ?? item.inProgressDate)!).getTime()
    : item.createdDate ? new Date(item.createdDate).getTime() : null;
  if (!startTs) return 0;
  const endDate = item.acceptanceTestingDate || item.resolutionDate;
  const endTs = endDate ? new Date(endDate).getTime() : Date.now();
  return Math.max(0, Math.floor((endTs - startTs) / 86_400_000));
}

// Fractional days since work started (In Progress, else created) until resolution or now. Null when there is no start.
function getRowCycleDays(item: JiraWorkItem): number | null {
  const start = item.cycleStartDate || item.inProgressDate || item.createdDate;
  const startTs = start ? new Date(start).getTime() : NaN;
  if (!Number.isFinite(startTs)) return null;
  const endDate = item.acceptanceTestingDate || item.resolutionDate;
  const endTs = endDate ? new Date(endDate).getTime() : Date.now();
  return Math.max(0, (endTs - startTs) / 86_400_000);
}

function formatStartDate(value: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatTimeTracking(item: JiraWorkItem) {
  const tracking = item.timeTracking;
  if (!tracking) return null;

  const spent = tracking.timeSpent || (typeof tracking.timeSpentSeconds === 'number' && tracking.timeSpentSeconds > 0 ? String(tracking.timeSpentSeconds) + 's' : null);
  const remaining = tracking.remainingEstimate || (typeof tracking.remainingEstimateSeconds === 'number' && tracking.remainingEstimateSeconds >= 0 ? String(tracking.remainingEstimateSeconds) + 's' : null);
  const original = tracking.originalEstimate || (typeof tracking.originalEstimateSeconds === 'number' && tracking.originalEstimateSeconds > 0 ? String(tracking.originalEstimateSeconds) + 's' : null);

  if (!spent && !remaining && !original) return null;
  return { spent, remaining, original };
}

function priorityStyle(priority: string): { chipStyle: React.CSSProperties; icon: string } {
  const k = priority.toLowerCase();
  if (k === 'show stopper' || k === 'highest' || k === 'critical' || k.includes('1')) {
    return { chipStyle: { background: 'rgba(218,30,40,0.12)', color: '#a2191f', borderRadius: 0 }, icon: 'keyboard_double_arrow_up' };
  }
  if (k === 'high' || k.includes('2')) {
    return { chipStyle: { background: 'rgba(241,194,27,0.2)', color: '#684e00', borderRadius: 0 }, icon: 'keyboard_arrow_up' };
  }
  if (k === 'medium' || k.includes('3')) {
    return { chipStyle: { background: 'rgba(241,194,27,0.1)', color: '#684e00', borderRadius: 0 }, icon: 'remove' };
  }
  if (k === 'low' || k.includes('4')) {
    return { chipStyle: { background: 'rgba(15,98,254,0.08)', color: '#0043ce', borderRadius: 0 }, icon: 'keyboard_arrow_down' };
  }
  if (k === 'lowest' || k === 'trivial') {
    return { chipStyle: { background: '#e0e0e0', color: '#525252', borderRadius: 0 }, icon: 'keyboard_double_arrow_down' };
  }
  return { chipStyle: { background: '#e0e0e0', color: '#525252', borderRadius: 0 }, icon: 'remove' };
}

function getTodayYmd(): string {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isPastEta(value: string): boolean {
  return value !== '' && value < getTodayYmd();
}

function readEtaMap(storageKey: string): EtaMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as EtaMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function compareItems(a: JiraWorkItem, b: JiraWorkItem, key: SortKey, dir: SortDir, etaByItemId: EtaMap): number {
  let r = 0;
  switch (key) {
    case 'status':
      // Known workflow order first; statuses not in the list sort alphabetically after them.
      r = statusRank(a.status) - statusRank(b.status) || a.status.localeCompare(b.status);
      break;
    case 'priority':
      r = priorityRank(a.priority) - priorityRank(b.priority) || a.priority.localeCompare(b.priority);
      break;
    case 'startDate': {
      const aDate = a.inProgressDate || '';
      const bDate = b.inProgressDate || '';
      r = aDate.localeCompare(bDate);
      break;
    }
    case 'cycleTime':
      // Fractional days; tickets with no start date sort as shortest.
      r = (getRowCycleDays(a) ?? -1) - (getRowCycleDays(b) ?? -1);
      break;
    case 'timeTracking':
      r = (a.timeTracking?.timeSpentSeconds || 0) - (b.timeTracking?.timeSpentSeconds || 0);
      break;
    case 'storyPoints':
      r = (a.storyPoints || 0) - (b.storyPoints || 0);
      break;
    case 'spillover':
      r = (b.spillover ? 1 : 0) - (a.spillover ? 1 : 0);
      break;
    case 'eta': {
      const aEta = etaByItemId[a.id] || '9999-12-31';
      const bEta = etaByItemId[b.id] || '9999-12-31';
      r = aEta.localeCompare(bEta);
      break;
    }
    default:
      r = String(a[key] ?? '').localeCompare(String(b[key] ?? ''));
      break;
  }
  return dir === 'asc' ? r : -r;
}

interface ColDef { key: SortKey; label: string; onlySpillover?: boolean }
const COLUMNS: ColDef[] = [
  { key: 'key', label: 'ID' },
  { key: 'summary', label: 'Title' },
  { key: 'issueType', label: 'Type' },
  { key: 'status', label: 'Status' },
  { key: 'assignee', label: 'Assignee' },
  { key: 'startDate', label: 'Start Date' },
  { key: 'eta', label: 'ETA' },
  { key: 'timeTracking', label: 'Time' },
  { key: 'cycleTime', label: 'Cycle Time' },
  { key: 'priority', label: 'Priority' },
  { key: 'storyPoints', label: 'Points' },
  { key: 'spillover', label: 'Carry Over', onlySpillover: true },
];

export default function WorkItemsTable({ items, showSpillover = false, showEta = true, etaStorageKey = DEFAULT_ETA_STORAGE_KEY }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('status');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [etaByItemId, setEtaByItemId] = useState<EtaMap>(() => readEtaMap(etaStorageKey));

  useEffect(() => {
    setEtaByItemId(readEtaMap(etaStorageKey));
  }, [etaStorageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(etaStorageKey, JSON.stringify(etaByItemId));
  }, [etaByItemId, etaStorageKey]);

  function handleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(key);
      // Longest cycle time first is the useful default; Status starts with Code Review, Priority with the highest.
      setSortDir(key === 'cycleTime' ? 'desc' : 'asc');
    }
  }

  function setItemEta(itemId: string, value: string) {
    setEtaByItemId(prev => {
      const next = { ...prev };
      if (value) next[itemId] = value;
      else delete next[itemId];
      return next;
    });
  }

  // Flat list sorted purely by the chosen column; ties fall back to ticket key so the order is stable.
  const sortedItems = useMemo(() => [...items].sort((a, b) =>
    compareItems(a, b, sortKey, sortDir, etaByItemId) || a.key.localeCompare(b.key, undefined, { numeric: true })
  ), [items, sortKey, sortDir, etaByItemId]);

  const cols = COLUMNS.filter(c => (!c.onlySpillover || showSpillover) && (c.key !== 'eta' || showEta));

  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-gray-400">
        <span className="material-symbols-outlined text-4xl block mb-2">inbox</span>
        <p className="text-sm">No work items found</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <ul className="flex flex-wrap gap-4 px-4 py-2 text-xs" aria-label="Row colour legend" style={{ color: '#525252' }}>
        {([['fast', 'Cycle time 3 days or less'], ['medium', 'Over 3 to 5 days'], ['slow', 'Over 5 days']] as const).map(([b, label]) => (
          <li key={b} className="inline-flex items-center gap-2">
            <span aria-hidden="true" style={{ width: 12, height: 12, background: CYCLE_BAND_COLORS[b].row, border: `1px solid ${CYCLE_BAND_COLORS[b].accent}`, borderLeftWidth: 4 }} />
            {label}
          </li>
        ))}
      </ul>
      <table className="w-full text-left" style={{ borderCollapse: 'collapse' }}>
        <thead style={{ background: '#f4f4f4', borderBottom: '1px solid #e0e0e0' }}>
          <tr>
            {cols.map(col => (
              <th
                key={col.key}
                onClick={() => handleSort(col.key)}
                className="px-4 py-3 whitespace-nowrap cursor-pointer select-none transition-colors"
                style={{ fontSize: '11px', fontWeight: 600, color: '#525252', textTransform: 'uppercase', letterSpacing: '0.08em' }}
                onMouseEnter={e => ((e.currentTarget as HTMLElement).style.background = '#e0e0e0')}
                onMouseLeave={e => ((e.currentTarget as HTMLElement).style.background = 'transparent')}
              >
                <span className="inline-flex items-center gap-1">
                  {col.label}
                  {sortKey === col.key
                    ? <span className="material-symbols-outlined" style={{ fontSize: '14px', color: 'var(--interactive)' }}>{sortDir === 'asc' ? 'arrow_upward' : 'arrow_downward'}</span>
                    : <span className="material-symbols-outlined" style={{ fontSize: '14px', color: '#c6c6c6' }}>unfold_more</span>
                  }
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedItems.map(item => {
                  const etaValue = etaByItemId[item.id] || '';
                  const etaExpired = isPastEta(etaValue);
                  const band = getCycleTimeBand(getRowCycleDays(item));
                  const bandColors = band ? CYCLE_BAND_COLORS[band] : null;
                  const rowBackground = bandColors ? bandColors.row : 'transparent';
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors"
                      style={{ borderTop: '1px solid #e0e0e0', background: rowBackground, boxShadow: bandColors ? `inset 4px 0 0 ${bandColors.accent}` : undefined }}
                      onMouseEnter={e => ((e.currentTarget as HTMLElement).style.background = '#edf5ff')}
                      onMouseLeave={e => ((e.currentTarget as HTMLElement).style.background = rowBackground)}
                    >
                      <td className="px-4 py-3 whitespace-nowrap" style={{ fontSize: '12px', fontFamily: 'IBM Plex Mono, Consolas, monospace', color: 'var(--interactive)', fontWeight: 600 }}>
                        {item.key}
                      </td>
                      <td className="px-4 py-3 text-sm max-w-xs" style={{ color: '#161616' }}>
                        <div className="flex items-center gap-1.5">
                          {item.isBlocked && (
                            <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#da1e28' }} title="Blocked">block</span>
                          )}
                          {showSpillover && item.spillover && (
                            <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#f1c21b' }} title="Carried over from a previous sprint">history</span>
                          )}
                          <span className="truncate" title={item.summary}>{item.summary}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs" style={{ color: '#525252' }}>{item.issueType}</span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs px-2.5 py-0.5 font-normal" style={{ ...statusStyle(item.status), borderRadius: 0 }}>
                            {item.status}
                          </span>
                          {isCodeReviewStatus(item.status) && item.codeReviewEnteredDate && (() => {
                            const days = calcDaysInCodeReview(item.codeReviewEnteredDate);
                            return (
                              <span
                                className="text-xs px-1.5 py-0.5 font-semibold"
                                style={codeReviewDayBadgeStyle(days)}
                                title={`In Code Review since ${new Date(item.codeReviewEnteredDate).toLocaleDateString()}`}
                              >
                                {days}d
                              </span>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm whitespace-nowrap" style={{ color: '#161616' }}>
                        {item.assignee}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-sm" style={{ color: item.inProgressDate ? '#161616' : '#a8a8a8' }}>
                        {formatStartDate(item.inProgressDate)}
                      </td>
                      {showEta && <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-col gap-1 min-w-[170px]">
                          <input
                            type="date"
                            value={etaValue}
                            onChange={e => setItemEta(item.id, e.target.value)}
                            className="px-2 py-2 text-sm"
                            style={{
                              border: etaExpired ? '1px solid #da1e28' : '1px solid #c6c6c6',
                              background: etaExpired ? 'rgba(218,30,40,0.08)' : '#ffffff',
                              color: etaExpired ? '#a2191f' : '#161616',
                              outline: 'none',
                            }}
                          />
                          {etaExpired && (
                            <span className="text-[11px] font-medium" style={{ color: '#a2191f' }}>
                              ETA has passed
                            </span>
                          )}
                        </div>
                      </td>}
                      <td className="px-4 py-3 whitespace-nowrap">
                        {(() => {
                          const tracking = formatTimeTracking(item);
                          if (!tracking) return <span style={{ color: '#c6c6c6', fontSize: '12px' }}>-</span>;

                          return (
                            <div
                              className="text-xs leading-5"
                              style={{ color: '#525252' }}
                              title={tracking.original ? 'Original: ' + tracking.original : undefined}
                            >
                              <div><span style={{ color: '#161616', fontWeight: 600 }}>Logged:</span> {tracking.spent || '-'}</div>
                              <div><span style={{ color: '#161616', fontWeight: 600 }}>Left:</span> {tracking.remaining || '-'}</div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {(() => {
                          const days = calcCycleTimeDays(item);
                          const done = !!item.resolutionDate;
                          let chipStyle: React.CSSProperties;
                          if (done) {
                            chipStyle = days <= 3 ? { background: 'rgba(36,161,72,0.12)', color: '#0e6027', borderRadius: 0 }
                              : days <= 7 ? { background: 'rgba(15,98,254,0.1)', color: '#0043ce', borderRadius: 0 }
                              : days <= 14 ? { background: 'rgba(241,194,27,0.15)', color: '#684e00', borderRadius: 0 }
                              : { background: 'rgba(218,30,40,0.12)', color: '#a2191f', borderRadius: 0 };
                          } else {
                            chipStyle = days <= 3 ? { background: '#e0e0e0', color: '#525252', borderRadius: 0 }
                              : days <= 7 ? { background: 'rgba(241,194,27,0.12)', color: '#684e00', borderRadius: 0 }
                              : days <= 14 ? { background: 'rgba(241,194,27,0.2)', color: '#684e00', borderRadius: 0 }
                              : { background: 'rgba(218,30,40,0.12)', color: '#a2191f', borderRadius: 0 };
                          }
                          return (
                            <span
                              className="inline-flex items-center gap-0.5 text-xs px-2 py-0.5 font-semibold"
                              style={chipStyle}
                              title={done ? `In Progress to Done: ${days} day${days !== 1 ? 's' : ''}` : `In Progress for ${days} day${days !== 1 ? 's' : ''} (ongoing)`}
                            >
                              {!done && <span className="material-symbols-outlined leading-none" style={{ fontSize: '11px' }}>timer</span>}
                              {days}d
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {(() => {
                          const p = priorityStyle(item.priority);
                          return (
                            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 font-normal" style={p.chipStyle}>
                              <span className="material-symbols-outlined leading-none" style={{ fontSize: '13px' }}>{p.icon}</span>
                              {item.priority}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-sm font-normal" style={{ color: '#161616' }}>{item.storyPoints || '-'}</span>
                      </td>
                      {showSpillover && (
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          {item.spillover
                            ? <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 font-medium" style={{ background: 'rgba(241,194,27,0.15)', color: '#684e00', borderRadius: 0 }}>
                                <span className="material-symbols-outlined leading-none" style={{ fontSize: '13px' }}>history</span>
                                Carried Over
                              </span>
                            : <span className="text-xs" style={{ color: '#c6c6c6' }}>-</span>
                          }
                        </td>
                      )}
                    </tr>
                  );
          })}
        </tbody>
      </table>
    </div>
  );
}
