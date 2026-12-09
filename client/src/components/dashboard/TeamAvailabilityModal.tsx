import { useEffect, useMemo, useState } from 'react';
import * as api from '../../api';
import type { TeamAvailabilityHistoryMap, WeeklyAvailabilityMap } from '../../api';

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
const HISTORY_START_WEEK = '2026-06-29';
const HISTORY_START_MONTH = '2026-07';
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const HOLIDAYS_2026: Record<string, { type: 'fixed' | 'optional'; name: string }> = {
  '2026-01-01': { type: 'fixed', name: "New Year's Day" },
  '2026-01-14': { type: 'optional', name: 'Makar Sankranti' },
  '2026-01-26': { type: 'fixed', name: 'Republic Day' },
  '2026-03-04': { type: 'fixed', name: 'Holi' },
  '2026-03-19': { type: 'optional', name: 'Chaitra Sukladi / Gudi Padava / Ugadi / Cheti Chand' },
  '2026-03-26': { type: 'optional', name: 'Ram Navami' },
  '2026-03-31': { type: 'optional', name: 'Mahavir Jayanti' },
  '2026-04-03': { type: 'optional', name: 'Good Friday' },
  '2026-04-14': { type: 'optional', name: "Vaisakhi / Vishu / Meshadi (Tamil New Year's Day)" },
  '2026-05-01': { type: 'optional', name: 'Buddha Purnima' },
  '2026-05-27': { type: 'optional', name: 'Id-ul-Zuha (Bakrid)' },
  '2026-06-26': { type: 'optional', name: 'Muharram' },
  '2026-08-26': { type: 'optional', name: 'Onam / Thiru Onam Day/ Milad-un-Nabi / Id-e-Milad' },
  '2026-08-28': { type: 'optional', name: 'Raksha Bandhan' },
  '2026-09-04': { type: 'optional', name: 'Janmashtami' },
  '2026-09-14': { type: 'optional', name: 'Ganesh Chaturthi / Vinayak Chathurthi' },
  '2026-10-02': { type: 'fixed', name: "Mahatma Gandhi's Birthday" },
  '2026-10-19': { type: 'optional', name: 'Dusshera (Mahashtami & Mahanavmi)' },
  '2026-10-20': { type: 'optional', name: 'Dusshera' },
  '2026-10-29': { type: 'optional', name: 'Karaka Chaturdasi (Karwa Chauth)' },
  '2026-11-09': { type: 'fixed', name: 'Diwali (Deepavali)' },
  '2026-11-11': { type: 'optional', name: 'Bhai Duj' },
  '2026-11-24': { type: 'optional', name: "Guru Nanak's Birthday" },
  '2026-12-25': { type: 'fixed', name: 'Christmas Day' },
};

interface Props {
  projectId: number;
  teamMembers: string[];
  onClose: () => void;
  onSaved?: () => void;
}

function getWeekStart(dateStr: string): string {
  const reference = new Date(dateStr + 'T12:00:00');
  const monday = new Date(reference);
  const day = monday.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  monday.setDate(monday.getDate() + diffToMonday);
  const iso = monday.toISOString().slice(0, 10);
  return iso < HISTORY_START_WEEK ? HISTORY_START_WEEK : iso;
}

function getMonthKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function shiftMonth(monthKey: string, deltaMonths: number): string {
  const [year, month] = monthKey.split('-').map(Number);
  const next = new Date(year, month - 1 + deltaMonths, 1);
  return getMonthKey(next);
}

function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

function createEmptyAvailability(teamMembers: string[]): WeeklyAvailabilityMap {
  return Object.fromEntries(teamMembers.map(member => [member, {}]));
}

function getWeekAvailability(
  history: TeamAvailabilityHistoryMap,
  weekStart: string,
  teamMembers: string[]
): WeeklyAvailabilityMap {
  const base = createEmptyAvailability(teamMembers);
  const saved = history[weekStart] || {};
  for (const member of teamMembers) {
    base[member] = { ...(saved[member] || {}) };
  }
  return base;
}

type MonthDay = {
  date: string;
  dayNumber: number;
  dayName: string;
  weekStart: string;
  isWeekend: boolean;
  holiday: { type: 'fixed' | 'optional'; name: string } | null;
};

function getMonthDays(monthKey: string): MonthDay[] {
  const [year, month] = monthKey.split('-').map(Number);
  const totalDays = new Date(year, month, 0).getDate();
  const days: MonthDay[] = [];

  for (let day = 1; day <= totalDays; day++) {
    const current = new Date(year, month - 1, day, 12, 0, 0);
    const date = current.toISOString().slice(0, 10);
    const jsDay = current.getDay();
    const isWeekend = jsDay === 0 || jsDay === 6;
    days.push({
      date,
      dayNumber: day,
      dayName: WEEK_DAYS[jsDay === 0 ? 0 : Math.max(0, jsDay - 1)] || 'Mon',
      weekStart: getWeekStart(date),
      isWeekend,
      holiday: HOLIDAYS_2026[date] || null,
    });
  }

  return days;
}

function getMonthAvailability(
  history: TeamAvailabilityHistoryMap,
  monthDays: MonthDay[],
  teamMembers: string[]
): TeamAvailabilityHistoryMap {
  const result: TeamAvailabilityHistoryMap = {};
  const monthWeekStarts = Array.from(new Set(monthDays.filter(day => !day.isWeekend).map(day => day.weekStart)));
  for (const weekStart of monthWeekStarts) {
    result[weekStart] = getWeekAvailability(history, weekStart, teamMembers);
  }
  return result;
}

export default function TeamAvailabilityModal({ projectId, teamMembers, onClose, onSaved }: Props) {
  const [availabilityHistory, setAvailabilityHistory] = useState<TeamAvailabilityHistoryMap>({});
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const todayMonth = getMonthKey(new Date());
    return todayMonth < HISTORY_START_MONTH ? HISTORY_START_MONTH : todayMonth;
  });
  const [availability, setAvailability] = useState<TeamAvailabilityHistoryMap>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const normalizedTeamMembers = useMemo(
    () => Array.from(new Set(teamMembers.filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [teamMembers]
  );

  const monthDays = useMemo(() => getMonthDays(selectedMonth), [selectedMonth]);
  const workdayCount = monthDays.filter(day => !day.isWeekend).length;
  const fixedHolidayCount = monthDays.filter(day => day.holiday?.type === 'fixed').length;
  const optionalHolidayCount = monthDays.filter(day => day.holiday?.type === 'optional').length;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.getProjectTeamAvailability(projectId)
      .then(res => {
        if (!active) return;
        const history = res.data.availabilityHistory || {};
        setAvailabilityHistory(history);
        setAvailability(getMonthAvailability(history, monthDays, normalizedTeamMembers));
      })
      .catch(err => {
        if (!active) return;
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        setAvailabilityHistory({});
        setAvailability(getMonthAvailability({}, monthDays, normalizedTeamMembers));
        setError(msg || 'Failed to load team availability');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [projectId, normalizedTeamMembers, monthDays]);

  useEffect(() => {
    setAvailability(getMonthAvailability(availabilityHistory, monthDays, normalizedTeamMembers));
  }, [availabilityHistory, monthDays, normalizedTeamMembers]);

  function toggleDay(member: string, weekStart: string, dayName: string) {
    setAvailability(prev => ({
      ...prev,
      [weekStart]: {
        ...(prev[weekStart] || createEmptyAvailability(normalizedTeamMembers)),
        [member]: {
          ...(prev[weekStart]?.[member] || {}),
          [dayName]: !(prev[weekStart]?.[member]?.[dayName]),
        },
      },
    }));
  }

  async function handleSave() {
    setSaving(true);
    setError('');
    try {
      const monthWeekStarts = Array.from(new Set(monthDays.filter(day => !day.isWeekend).map(day => day.weekStart)));
      const payloadEntries = monthWeekStarts.map(weekStart => {
        const payload = createEmptyAvailability(normalizedTeamMembers);
        for (const member of normalizedTeamMembers) {
          payload[member] = { ...(availability[weekStart]?.[member] || {}) };
        }
        return [weekStart, payload] as const;
      });

      await Promise.all(payloadEntries.map(([weekStart, payload]) => api.saveProjectTeamAvailability(projectId, weekStart, payload)));

      setAvailabilityHistory(prev => {
        const next = { ...prev };
        for (const [weekStart, payload] of payloadEntries) {
          next[weekStart] = payload;
        }
        return next;
      });
      onSaved?.();
      onClose();
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Failed to save team availability');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9500,
        background: 'rgba(7, 15, 28, 0.52)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'stretch',
        justifyContent: 'stretch',
        padding: 0,
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          background: 'linear-gradient(180deg, #fbfcfe 0%, #f4f7fb 100%)',
          width: '100vw',
          height: '100vh',
          border: '1px solid rgba(255,255,255,0.18)',
          boxShadow: '0 24px 80px rgba(0,0,0,0.22)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            padding: '26px 30px 22px',
            background: 'linear-gradient(135deg, #10243c 0%, #1a3554 55%, #254d77 100%)',
            borderBottom: '1px solid rgba(255,255,255,0.12)',
            color: '#f7fbff',
          }}
        >
          <div>
            <div style={{ fontSize: 12, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'rgba(226,240,255,0.75)', marginBottom: 8 }}>
              Resource Planning
            </div>
            <h2 style={{ fontSize: 28, lineHeight: 1.1, fontWeight: 700, margin: 0 }}>Team Availability</h2>
            <p style={{ fontSize: 14, color: 'rgba(232,242,252,0.82)', marginTop: 10, maxWidth: 760 }}>
              Review the entire month in one place, mark unavailable days quickly, and keep fixed and optional holidays visible while planning.
            </p>
          </div>
          <button
            onClick={onClose}
            style={{
              width: 48,
              height: 48,
              borderRadius: 14,
              border: '1px solid rgba(255,255,255,0.18)',
              background: 'rgba(255,255,255,0.08)',
              color: '#f7fbff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 28 }}>close</span>
          </button>
        </div>

        <div style={{ padding: '18px 24px 0', background: 'rgba(255,255,255,0.82)', borderBottom: '1px solid #d9e2ec' }}>
          {error && (
            <div style={{ background: '#fff1f1', border: '1px solid #ffc9cf', borderLeft: '4px solid #da1e28', color: '#a2191f', padding: '12px 14px', fontSize: 13, marginBottom: 16, borderRadius: 10 }}>
              {error}
            </div>
          )}

          <div className="flex items-end justify-between gap-4 flex-wrap" style={{ marginBottom: 18 }}>
            <div className="flex items-end gap-3 flex-wrap">
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#52606d', marginBottom: 8, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Month</label>
                <input
                  type="month"
                  min={HISTORY_START_MONTH}
                  value={selectedMonth}
                  onChange={e => setSelectedMonth(e.target.value || selectedMonth)}
                  style={{
                    padding: '12px 14px',
                    fontSize: 16,
                    border: '1px solid #cbd5e1',
                    color: '#10243c',
                    borderRadius: 12,
                    background: '#ffffff',
                    minWidth: 210,
                    boxShadow: '0 1px 2px rgba(16,36,60,0.04)',
                  }}
                />
              </div>
              <button
                onClick={() => setSelectedMonth(prev => shiftMonth(prev, -1))}
                disabled={selectedMonth <= HISTORY_START_MONTH}
                style={{
                  padding: '12px 16px',
                  fontSize: 14,
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334e68',
                  borderRadius: 12,
                  cursor: selectedMonth <= HISTORY_START_MONTH ? 'not-allowed' : 'pointer',
                  opacity: selectedMonth <= HISTORY_START_MONTH ? 0.55 : 1,
                  fontWeight: 600,
                }}
              >
                Previous Month
              </button>
              <button
                onClick={() => setSelectedMonth(prev => shiftMonth(prev, 1))}
                style={{
                  padding: '12px 16px',
                  fontSize: 14,
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334e68',
                  borderRadius: 12,
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Next Month
              </button>
            </div>

            <div className="flex items-center gap-3 flex-wrap" style={{ color: '#52606d', fontSize: 13 }}>
              <span style={{ fontSize: 18, fontWeight: 700, color: '#10243c' }}>{formatMonthLabel(selectedMonth)}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 999, background: '#eef6ff' }}>
                <span style={{ width: 11, height: 11, display: 'inline-block', borderRadius: 999, background: '#8bc48f' }} />
                {fixedHolidayCount} Fixed Holiday{fixedHolidayCount === 1 ? '' : 's'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 999, background: '#fff4e5' }}>
                <span style={{ width: 11, height: 11, display: 'inline-block', borderRadius: 999, background: '#f0b46d' }} />
                {optionalHolidayCount} Optional Holiday{optionalHolidayCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', paddingBottom: 18 }}>
            <div style={{ background: '#ffffff', border: '1px solid #d9e2ec', borderRadius: 16, padding: '14px 16px', boxShadow: '0 6px 18px rgba(15, 23, 42, 0.04)' }}>
              <div style={{ fontSize: 11, color: '#7b8794', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>Team Members</div>
              <div style={{ fontSize: 26, fontWeight: 700, color: '#10243c' }}>{normalizedTeamMembers.length}</div>
            </div>
            <div style={{ background: '#ffffff', border: '1px solid #d9e2ec', borderRadius: 16, padding: '14px 16px', boxShadow: '0 6px 18px rgba(15, 23, 42, 0.04)' }}>
              <div style={{ fontSize: 11, color: '#7b8794', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>Workdays in View</div>
              <div style={{ fontSize: 26, fontWeight: 700, color: '#10243c' }}>{workdayCount}</div>
            </div>
            <div style={{ background: '#eaf7ee', border: '1px solid #cde9d0', borderRadius: 16, padding: '14px 16px', boxShadow: '0 6px 18px rgba(15, 23, 42, 0.04)' }}>
              <div style={{ fontSize: 11, color: '#497d4e', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>Fixed Holiday Color</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#246b2d' }}>Light Green</div>
            </div>
            <div style={{ background: '#fff4e8', border: '1px solid #f2d5aa', borderRadius: 16, padding: '14px 16px', boxShadow: '0 6px 18px rgba(15, 23, 42, 0.04)' }}>
              <div style={{ fontSize: 11, color: '#9a5b14', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>Optional Holiday Color</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#b16811' }}>Light Orange</div>
            </div>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, padding: '18px 24px 24px', overflow: 'hidden' }}>
          {loading ? (
            <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6f6f6f', fontSize: 14, background: 'rgba(255,255,255,0.7)', border: '1px solid #d9e2ec', borderRadius: 18 }}>
              Loading team availability...
            </div>
          ) : normalizedTeamMembers.length === 0 ? (
            <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6f6f6f', fontSize: 14, background: 'rgba(255,255,255,0.7)', border: '1px solid #d9e2ec', borderRadius: 18 }}>
              No configured assignees found for this project.
            </div>
          ) : (
            <div
              style={{
                height: '100%',
                background: '#ffffff',
                border: '1px solid #d9e2ec',
                borderRadius: 20,
                boxShadow: '0 18px 40px rgba(15, 23, 42, 0.06)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <div style={{ padding: '14px 18px', borderBottom: '1px solid #e6edf5', background: 'linear-gradient(180deg, #ffffff 0%, #f8fbff 100%)' }}>
                <div style={{ fontSize: 13, color: '#52606d' }}>
                  Click a weekday cell to switch between <span style={{ color: '#1f9d55', fontWeight: 700 }}>On</span> and <span style={{ color: '#d64545', fontWeight: 700 }}>Off</span>. Weekends stay muted for faster scanning.
                </div>
              </div>

              <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, minWidth: 1500 }}>
                  <thead>
                    <tr>
                      <th
                        style={{
                          position: 'sticky',
                          left: 0,
                          top: 0,
                          zIndex: 4,
                          textAlign: 'left',
                          padding: '18px 18px',
                          fontSize: 12,
                          color: '#52606d',
                          borderBottom: '1px solid #d9e2ec',
                          background: '#f7fafc',
                          width: 260,
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                        }}
                      >
                        Team Member
                      </th>
                      {monthDays.map(day => (
                        <th
                          key={day.date}
                          style={{
                            position: 'sticky',
                            top: 0,
                            zIndex: 3,
                            textAlign: 'center',
                            padding: '14px 6px',
                            fontSize: 11,
                            color: day.isWeekend ? '#7b8794' : '#334e68',
                            borderBottom: '1px solid #d9e2ec',
                            background: day.holiday?.type === 'fixed'
                              ? '#dff3e2'
                              : day.holiday?.type === 'optional'
                                ? '#ffe9d1'
                                : day.isWeekend
                                  ? '#f4f6f8'
                                  : '#fbfdff',
                            minWidth: 52,
                          }}
                          title={day.holiday ? `${day.holiday.name} (${day.holiday.type === 'fixed' ? 'Fixed Holiday' : 'Optional Holiday'})` : day.isWeekend ? 'Weekend' : day.date}
                        >
                          <div style={{ fontSize: 18, lineHeight: 1, fontWeight: 700, color: '#10243c', marginBottom: 6 }}>{day.dayNumber}</div>
                          <div style={{ fontSize: 11, fontWeight: 600 }}>{new Date(day.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })}</div>
                          {day.holiday && (
                            <div style={{ marginTop: 5, fontSize: 9, letterSpacing: '0.05em', textTransform: 'uppercase', color: day.holiday.type === 'fixed' ? '#2d6a35' : '#a15c0f' }}>
                              {day.holiday.type}
                            </div>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {normalizedTeamMembers.map((member, rowIndex) => (
                      <tr key={member}>
                        <td
                          style={{
                            position: 'sticky',
                            left: 0,
                            zIndex: 2,
                            padding: '16px 18px',
                            fontSize: 22,
                            color: '#10243c',
                            fontWeight: 600,
                            borderBottom: '1px solid #eef2f6',
                            background: rowIndex % 2 === 0 ? '#ffffff' : '#f9fbfd',
                            boxShadow: '8px 0 14px -12px rgba(15,23,42,0.18)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {member}
                        </td>
                        {monthDays.map(day => {
                          const unavailable = !day.isWeekend && !!availability[day.weekStart]?.[member]?.[day.dayName];
                          const cellBackground = day.holiday?.type === 'fixed'
                            ? '#f1fbf2'
                            : day.holiday?.type === 'optional'
                              ? '#fff6ec'
                              : day.isWeekend
                                ? rowIndex % 2 === 0 ? '#f7f8fa' : '#f3f5f7'
                                : rowIndex % 2 === 0 ? '#ffffff' : '#fcfdff';

                          return (
                            <td key={day.date} style={{ padding: 8, textAlign: 'center', borderBottom: '1px solid #eef2f6', background: cellBackground }}>
                              {day.isWeekend ? (
                                <span style={{ fontSize: 16, color: '#9aa5b1' }}>-</span>
                              ) : (
                                <button
                                  onClick={() => toggleDay(member, day.weekStart, day.dayName)}
                                  style={{
                                    width: '100%',
                                    minWidth: 44,
                                    padding: '10px 0',
                                    fontSize: 14,
                                    fontWeight: 700,
                                    border: unavailable ? '1px solid #f0b7b7' : '1px solid #cfe8d4',
                                    cursor: 'pointer',
                                    borderRadius: 12,
                                    background: unavailable ? 'linear-gradient(180deg, #fff3f3 0%, #ffe2e2 100%)' : 'linear-gradient(180deg, #eefaf0 0%, #dbf2e0 100%)',
                                    color: unavailable ? '#c53030' : '#1f9d55',
                                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.65)',
                                  }}
                                  title={`${day.date}${day.holiday ? ` • ${day.holiday.name}` : ''} • Click to mark ${member} as ${unavailable ? 'available' : 'unavailable'}`}
                                >
                                  {unavailable ? 'Off' : 'On'}
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            padding: '18px 24px',
            borderTop: '1px solid #d9e2ec',
            background: 'rgba(255,255,255,0.92)',
            backdropFilter: 'blur(10px)',
          }}
        >
          <p style={{ fontSize: 13, color: '#52606d', margin: 0 }}>
            The Daily Status Report will continue using the saved week-level availability automatically.
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              style={{
                padding: '12px 18px',
                fontSize: 14,
                fontWeight: 600,
                color: '#334e68',
                background: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={loading || saving || normalizedTeamMembers.length === 0}
              style={{
                padding: '12px 20px',
                fontSize: 14,
                fontWeight: 700,
                color: '#ffffff',
                background: saving ? 'linear-gradient(135deg, rgba(37,99,235,0.55) 0%, rgba(37,99,235,0.7) 100%)' : 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                border: 'none',
                borderRadius: 12,
                cursor: saving ? 'not-allowed' : 'pointer',
                boxShadow: '0 12px 24px rgba(37, 99, 235, 0.22)',
              }}
            >
              {saving ? 'Saving...' : 'Save Month'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
