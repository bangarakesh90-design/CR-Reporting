import { useState, useEffect, useCallback, useRef } from 'react';
import { useChatbot } from '../contexts/ChatbotContext';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Cell, LabelList,
} from 'recharts';
import * as api from '../api';
import type { AnalyticsPeriod, TopPerformersResponse, DailyReportData, WeeklyTimeResponse, TeamProductivityResponse } from '../api';
import DailyReportModal from '../components/dashboard/DailyReportModal';
import type { AnalyticsChatData } from '../chatbot/registry';

const MEDAL_COLORS = ['#f1c21b', '#a8a8a8', '#c87533'];
const BAR_BLUE = '#0f62fe';
const BAR_TEAL = '#0072c3';
const BAR_GREEN = '#24a148';

function rankIcon(rank: number) {
  if (rank === 1) return '1st';
  if (rank === 2) return '2nd';
  if (rank === 3) return '3rd';
  return `#${rank}`;
}

function initials(name: string) {
  return name.split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
}

function escapeExcelCell(value: string | number | null | undefined): string {
  const safe = value === null || value === undefined ? '' : String(value);
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function BarTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; fill: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', padding: '10px 14px', fontSize: 13 }}>
      <p style={{ fontWeight: 600, color: '#161616', marginBottom: 4 }}>{label}</p>
      {payload.map(p => (
        <p key={p.name} style={{ color: p.fill, margin: '2px 0' }}>
          <span style={{ color: '#525252' }}>{p.name}: </span>
          <strong>{p.value}</strong>
        </p>
      ))}
    </div>
  );
}

interface Props {
  projectId: number | null;
}

export default function AnalyticsPage({ projectId }: Props) {
  const now = new Date();
  const initialDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const [month, setMonth] = useState(initialDate.getMonth() + 1);
  const [year, setYear] = useState(initialDate.getFullYear());
  const [period, setPeriod] = useState<AnalyticsPeriod>('monthly');
  const [data, setData] = useState<TopPerformersResponse | null>(null);
  const [weeklyTime, setWeeklyTime] = useState<WeeklyTimeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [timeLoading, setTimeLoading] = useState(false);
  const loadId = useRef(0);
  const [error, setError] = useState('');
  const [timeError, setTimeError] = useState('');
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [expandedTimeRow, setExpandedTimeRow] = useState<string | null>(null);
  const [dailyReport, setDailyReport] = useState<DailyReportData | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');
  const [teamProductivityOpen, setTeamProductivityOpen] = useState(false);
  const [teamProductivityFrom, setTeamProductivityFrom] = useState(initialDate.toISOString().slice(0, 10));
  const [teamProductivityTo, setTeamProductivityTo] = useState(new Date(initialDate.getFullYear(), initialDate.getMonth() + 1, 0).toISOString().slice(0, 10));
  const [teamProductivityLoading, setTeamProductivityLoading] = useState(false);
  const [teamProductivityError, setTeamProductivityError] = useState('');
  const [teamProductivity, setTeamProductivity] = useState<TeamProductivityResponse | null>(null);

  // The two Jira requests are independent: run them in parallel and show each section as soon as it arrives.
  // A newer load invalidates older in-flight responses.
  const load = useCallback(() => {
    const id = ++loadId.current;
    setLoading(true);
    setTimeLoading(true);
    setError('');
    setTimeError('');
    setData(null);
    setWeeklyTime(null);

    api.getTopPerformers(month, year, period, projectId ?? undefined)
      .then(res => { if (id === loadId.current) setData(res.data); })
      .catch((err: unknown) => {
        if (id !== loadId.current) return;
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        setError(msg || 'Failed to load analytics data');
      })
      .finally(() => { if (id === loadId.current) setLoading(false); });

    api.getWeeklyTime(month, year, period, projectId ?? undefined)
      .then(res => { if (id === loadId.current) setWeeklyTime(res.data); })
      .catch((err: unknown) => {
        if (id !== loadId.current) return;
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
        setTimeError(msg || 'Failed to load weekly time data');
      })
      .finally(() => { if (id === loadId.current) setTimeLoading(false); });
  }, [month, year, period, projectId]);

  useEffect(() => { load(); }, [load, projectId]);

  const { setPageContext } = useChatbot();
  useEffect(() => {
    if (!data && !weeklyTime && !teamProductivity) { setPageContext(null); return; }
    const lines: string[] = [];
    const projectName = data?.projectName || weeklyTime?.projectName || teamProductivity?.projectName || 'Unknown project';
    const periodLabel = data?.periodLabel || weeklyTime?.periodLabel || '';
    lines.push(`Page: Analytics — ${projectName}`);
    lines.push(`Period: ${periodLabel} (${period})`);

    if (data && data.performers.length > 0) {
      const totalTickets = data.performers.reduce((s, p) => s + p.ticketsDelivered, 0);
      lines.push(`\nTop Performers (${periodLabel}): ${data.performers.length} contributors, ${totalTickets} total tickets`);
      data.performers.forEach((p, i) => {
        const ct = p.avgCycleTimeDays !== null ? `, avg cycle time ${p.avgCycleTimeDays}d` : '';
        lines.push(`  ${i + 1}. ${p.assignee}: ${p.ticketsDelivered} tickets${ct}`);
      });
      const validCt = data.performers.filter(p => p.avgCycleTimeDays !== null);
      if (validCt.length) {
        const avg = (validCt.reduce((s, p) => s + (p.avgCycleTimeDays ?? 0), 0) / validCt.length).toFixed(1);
        lines.push(`Team avg cycle time: ${avg} days`);
      }
    }

    if (weeklyTime && weeklyTime.assignees.length > 0) {
      const totalSecs = weeklyTime.assignees.reduce((s, a) => s + a.totalSeconds, 0);
      const totalHours = +(totalSecs / 3600).toFixed(2);
      lines.push(`\nWeekly Logged Time — total across all: ${totalHours} hours`);
      weeklyTime.assignees.forEach(a => {
        const hrs = +(a.totalSeconds / 3600).toFixed(2);
        lines.push(`  ${a.assignee}: ${a.totalDisplay} (${hrs} hours)`);
      });
    }

    if (teamProductivity && teamProductivity.rows.length > 0) {
      lines.push(`\nTeam Productivity (${teamProductivity.from} to ${teamProductivity.to}):`);
      teamProductivity.rows.forEach(r => {
        const ct = r.medianTicketCycleTime ? `, median cycle ${r.medianTicketCycleTime}` : '';
        lines.push(`  ${r.name} (${r.role || 'N/A'}): ${r.totalPoints} pts, ${r.storyCount} stories, ${r.prsMerged} PRs merged${ct}`);
      });
    }

    const chatData: AnalyticsChatData = {
      projectName,
      periodLabel,
      performers: (data?.performers || []).map(p => ({ assignee: p.assignee, ticketsDelivered: p.ticketsDelivered, avgCycleTimeDays: p.avgCycleTimeDays })),
      weeklyTime: (weeklyTime?.assignees || []).map(a => ({ assignee: a.assignee, hours: +(a.totalSeconds / 3600).toFixed(2) })),
      teamProductivity: (teamProductivity?.rows || []).map(r => ({ name: r.name, role: r.role, totalPoints: r.totalPoints, storyCount: r.storyCount, prsMerged: r.prsMerged, medianTicketCycleTime: r.medianTicketCycleTime })),
    };

    setPageContext({ pageName: 'Analytics', projectName, summary: lines.join('\n'), data: chatData });
    return () => setPageContext(null);
  }, [data, weeklyTime, teamProductivity, month, year, period, setPageContext]);

  useEffect(() => {
    if (!projectId) {
      setTeamProductivity(null);
      setTeamProductivityError('');
      return;
    }
    const lastMonthStart = initialDate.toISOString().slice(0, 10);
    const lastMonthEnd = new Date(initialDate.getFullYear(), initialDate.getMonth() + 1, 0).toISOString().slice(0, 10);
    setTeamProductivityFrom(lastMonthStart);
    setTeamProductivityTo(lastMonthEnd);
    loadTeamProductivity(lastMonthStart, lastMonthEnd);
  }, [projectId]);

  async function openDailyReport() {
    if (!projectId) return;
    setReportError('');
    setReportLoading(true);
    try {
      const res = await api.getDailyReport(projectId);
      setDailyReport(res.data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setReportError(msg || 'Failed to generate daily report');
    } finally {
      setReportLoading(false);
    }
  }


  async function loadTeamProductivity(from: string, to: string) {
    if (!projectId) return;
    setTeamProductivityLoading(true);
    setTeamProductivityError('');
    try {
      const res = await api.getTeamProductivity(projectId, from, to);
      setTeamProductivity(res.data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setTeamProductivityError(msg || 'Failed to load team productivity');
    } finally {
      setTeamProductivityLoading(false);
    }
  }

  function openTeamProductivity() {
    if (!projectId) return;
    setTeamProductivityOpen(true);
    // Always reload on open so a report fetched earlier (e.g. before a fix or config change) is never shown stale.
    loadTeamProductivity(teamProductivityFrom, teamProductivityTo);
  }

  function exportTeamProductivityExcel() {
    if (!teamProductivity || teamProductivity.rows.length === 0) return;

    const headers = [
      'Name',
      'Role',
      'Total Points (Story + Bug + Task + Defect)',
      'Story Count',
      'Story Defect Count',
      'Prod Bug Count',
      'Task Count',
      'Avg. Ticket Cycle Time',
      'Median Ticket Cycle Time',
      'PRs Created',
      'PRs Merged',
      'Total Comments Recd. Excl. Self',
      'Avg. Comments/PR Excl. Self',
      'Total Commits',
      'PR Changes Requested by Reviewer',
      'Avg. PR Cycle Time',
      'Median PR Cycle Time',
    ];

    const rows = teamProductivity.rows.map(row => [
      row.name,
      row.role || '',
      row.totalPoints,
      row.storyCount,
      row.storyDefectCount,
      row.prodBugCount,
      row.taskCount,
      row.avgTicketCycleTime ?? '',
      row.medianTicketCycleTime ?? '',
      row.prsCreated,
      row.prsMerged,
      row.totalCommentsReceivedExclSelf,
      row.avgCommentsPerPrExclSelf ?? '',
      row.totalCommits,
      row.prChangesRequestedByReviewer,
      row.avgPrCycleTime ?? '',
      row.medianPrCycleTime ?? '',
    ]);

    const tableRows = [headers, ...rows]
      .map((row, index) => {
        const tag = index === 0 ? 'th' : 'td';
        return `<tr>${row.map(cell => `<${tag}>${escapeExcelCell(cell)}</${tag}>`).join('')}</tr>`;
      })
      .join('');

    const projectName = (teamProductivity.projectName || 'project').replace(/[^a-z0-9]+/gi, '_');
    const fileName = `${projectName}_team_productivity_${teamProductivity.from}_to_${teamProductivity.to}.xls`;
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8" /></head><body><table>${tableRows}</table></body></html>`;
    const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const performers = data?.performers || [];
  const weeklyAssignees = weeklyTime?.assignees || [];
  const weeks = weeklyTime?.weeks || [];

  const chartData = performers.map((p, i) => ({
    name: p.assignee.split(' ')[0],
    fullName: p.assignee,
    tickets: p.ticketsDelivered,
    cycleTime: p.avgCycleTimeDays ?? 0,
    rank: i + 1,
  }));

  const years = Array.from({ length: 3 }, (_, i) => now.getFullYear() - i);
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  const weekGridColumns = `220px repeat(${Math.max(weeks.length, 1)}, minmax(110px, 1fr)) 110px`;
  const hasWeeklyLoggedTime = weeklyAssignees.some(assignee => assignee.totalSeconds > 0);

  return (
    <div className="p-6 space-y-6" style={{ background: '#f4f4f4', minHeight: '100vh' }}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-normal" style={{ color: '#161616' }}>Analytics</h1>
          <p className="text-sm mt-0.5" style={{ color: '#6f6f6f' }}>
            Top performers - {data?.periodLabel || weeklyTime?.periodLabel || '-'}
            {(data?.projectName || weeklyTime?.projectName) && (
              <span style={{ color: '#525252' }}> · {data?.projectName || weeklyTime?.projectName}</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {period !== 'yearly' && (
            <div className="flex items-center gap-1" style={{ borderBottom: '1px solid #8d8d8d' }}>
              <span className="material-symbols-outlined text-base" style={{ color: '#6f6f6f' }}>calendar_month</span>
              <select
                value={month}
                onChange={e => setMonth(Number(e.target.value))}
                className="px-2 py-1 text-sm bg-transparent"
                style={{ border: 'none', outline: 'none', color: '#161616' }}
              >
                {months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1" style={{ borderBottom: '1px solid #8d8d8d' }}>
            <select
              value={year}
              onChange={e => setYear(Number(e.target.value))}
              className="px-2 py-1 text-sm bg-transparent"
              style={{ border: 'none', outline: 'none', color: '#161616' }}
            >
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {[
              { key: 'monthly', label: 'Monthly Performer' },
              { key: 'quarterly', label: 'Team Performance Quarterly' },
              { key: 'yearly', label: 'Team Performance Yearly' },
            ].map(tab => {
              const active = period === tab.key;
              return (
                <button
                  key={tab.key}
                  onClick={() => setPeriod(tab.key as AnalyticsPeriod)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    padding: '6px 12px', fontSize: 13, fontWeight: 500,
                    background: active ? 'rgba(15,98,254,0.08)' : '#ffffff',
                    color: active ? 'var(--interactive)' : '#525252',
                    border: active ? '1px solid var(--interactive)' : '1px solid #e0e0e0',
                    borderRadius: 0, cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {projectId && (
            <>
              <button
                onClick={openDailyReport}
                disabled={reportLoading}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                  padding: '6px 16px', fontSize: 13, fontWeight: 500,
                  background: '#ffffff', color: '#161616',
                  border: '1px solid #e0e0e0', borderRadius: 0,
                  cursor: reportLoading ? 'not-allowed' : 'pointer',
                  opacity: reportLoading ? 0.6 : 1,
                }}
              >
                <span className="material-symbols-outlined text-sm">description</span>
                {reportLoading ? 'Generating...' : 'Daily Status Report'}
              </button>

              <button
                onClick={openTeamProductivity}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                  padding: '6px 16px', fontSize: 13, fontWeight: 500,
                  background: '#ffffff', color: '#161616',
                  border: '1px solid #e0e0e0', borderRadius: 0,
                  cursor: 'pointer',
                }}
              >
                <span className={`material-symbols-outlined text-sm ${teamProductivityLoading ? 'animate-spin' : ''}`}>
                  {teamProductivityLoading ? 'refresh' : 'analytics'}
                </span>
                Team Productivity
              </button>
            </>
          )}

          <button
            onClick={load}
            disabled={loading || timeLoading}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              padding: '6px 16px', fontSize: 13, fontWeight: 500,
              background: 'var(--interactive)', color: '#ffffff',
              border: 'none', borderRadius: 0, cursor: loading || timeLoading ? 'not-allowed' : 'pointer',
              opacity: loading || timeLoading ? 0.6 : 1,
            }}
          >
            <span className="material-symbols-outlined text-sm">refresh</span>
            {loading || timeLoading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28', padding: '12px 16px', fontSize: 13, color: '#da1e28' }}>
          {error}
        </div>
      )}

      {timeError && (
        <div style={{ background: '#fff8e1', borderLeft: '4px solid #f1c21b', padding: '12px 16px', fontSize: 13, color: '#8a6a00' }}>
          {timeError}
        </div>
      )}

      {loading && (
        <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', padding: 40, textAlign: 'center', color: '#6f6f6f', fontSize: 14 }}>
          <span className="material-symbols-outlined" style={{ fontSize: 32, display: 'block', marginBottom: 8, color: '#c6c6c6' }}>hourglass_top</span>
          Fetching data from Jira...
        </div>
      )}

      {!loading && !error && data && performers.length === 0 && (
        <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', padding: 40, textAlign: 'center', color: '#6f6f6f', fontSize: 14 }}>
          <span className="material-symbols-outlined" style={{ fontSize: 32, display: 'block', marginBottom: 8, color: '#c6c6c6' }}>inbox</span>
          No resolved tickets found for {data.periodLabel}.
        </div>
      )}

      {!loading && performers.length > 0 && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              {
                label: period === 'monthly' ? 'Total Tickets Delivered' : period === 'quarterly' ? 'Quarter Tickets Delivered' : 'Year Tickets Delivered',
                value: performers.reduce((s, p) => s + p.ticketsDelivered, 0),
                icon: 'task_alt',
                color: BAR_GREEN,
              },
              {
                label: 'Active Contributors',
                value: performers.length,
                icon: 'group',
                color: BAR_BLUE,
              },
              {
                label: period === 'monthly' ? 'Monthly Performer' : period === 'quarterly' ? 'Quarterly Performer' : 'Yearly Performer',
                value: performers[0]?.assignee.split(' ')[0] || '-',
                icon: 'emoji_events',
                color: '#f1c21b',
              },
              {
                label: 'Avg Cycle Time (days)',
                value: (() => {
                  const valid = performers.filter(p => p.avgCycleTimeDays !== null);
                  if (!valid.length) return '-';
                  const avg = valid.reduce((s, p) => s + (p.avgCycleTimeDays ?? 0), 0) / valid.length;
                  return avg.toFixed(1);
                })(),
                icon: 'timer',
                color: BAR_TEAL,
              },
            ].map(card => (
              <div key={card.label} style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, padding: '16px 20px' }}>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-medium uppercase" style={{ color: '#525252', letterSpacing: '0.08em' }}>{card.label}</p>
                  <span className="material-symbols-outlined" style={{ fontSize: 20, color: card.color }}>{card.icon}</span>
                </div>
                <p style={{ fontSize: 28, fontWeight: 300, color: '#161616', lineHeight: 1.1 }}>{card.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, padding: '20px 24px' }}>
              <h2 className="text-sm font-semibold mb-1" style={{ color: '#161616' }}>Tickets Delivered</h2>
              <p className="text-xs mb-4" style={{ color: '#6f6f6f' }}>Resolved issues per assignee</p>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={chartData} layout="vertical" margin={{ left: 8, right: 40, top: 0, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke="#f4f4f4" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#6f6f6f' }} tickLine={false} axisLine={false} />
                  <YAxis dataKey="name" type="category" tick={{ fontSize: 12, fill: '#161616' }} tickLine={false} axisLine={false} width={72} />
                  <Tooltip content={<BarTooltip />} cursor={{ fill: 'rgba(15,98,254,0.04)' }} />
                  <Bar dataKey="tickets" name="Tickets" radius={0} maxBarSize={22}>
                    {chartData.map((entry, index) => (
                      <Cell key={entry.fullName} fill={index < 3 ? MEDAL_COLORS[index] : BAR_BLUE} />
                    ))}
                    <LabelList dataKey="tickets" position="right" style={{ fontSize: 12, fill: '#525252', fontWeight: 600 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, padding: '20px 24px' }}>
              <h2 className="text-sm font-semibold mb-1" style={{ color: '#161616' }}>Avg Cycle Time</h2>
              <p className="text-xs mb-4" style={{ color: '#6f6f6f' }}>Days from In Progress to Done (lower is better)</p>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={chartData.filter(d => d.cycleTime > 0)} layout="vertical" margin={{ left: 8, right: 50, top: 0, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke="#f4f4f4" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#6f6f6f' }} tickLine={false} axisLine={false} />
                  <YAxis dataKey="name" type="category" tick={{ fontSize: 12, fill: '#161616' }} tickLine={false} axisLine={false} width={72} />
                  <Tooltip content={<BarTooltip />} cursor={{ fill: 'rgba(15,98,254,0.04)' }} />
                  <Bar dataKey="cycleTime" name="Avg days" radius={0} fill={BAR_TEAL} maxBarSize={22}>
                    <LabelList dataKey="cycleTime" position="right" style={{ fontSize: 12, fill: '#525252', fontWeight: 600 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      {timeLoading && !loading && (
        <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', padding: 24, textAlign: 'center', color: '#6f6f6f', fontSize: 14 }}>
          Loading weekly logged time from Jira...
        </div>
      )}

      {!timeLoading && weeklyTime && (
        <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0 }}>
          <div className="px-5 py-4 flex items-center gap-3" style={{ borderBottom: '1px solid #e0e0e0' }}>
            <span className="material-symbols-outlined" style={{ color: 'var(--interactive)', fontSize: 20 }}>schedule</span>
            <div>
              <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>Weekly Logged Time</h2>
              <p className="text-xs mt-0.5" style={{ color: '#6f6f6f' }}>Total Jira worklogs per assignee, grouped by week. Click a row to inspect tickets.</p>
            </div>
          </div>

          {!hasWeeklyLoggedTime ? (
            <div style={{ padding: 32, textAlign: 'center', color: '#6f6f6f', fontSize: 14 }}>
              <span className="material-symbols-outlined" style={{ fontSize: 32, display: 'block', marginBottom: 8, color: '#c6c6c6' }}>schedule</span>
              No logged time found for {weeklyTime.periodLabel}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div
                className="grid text-xs font-medium uppercase px-5 py-2"
                style={{
                  gridTemplateColumns: weekGridColumns,
                  background: '#f4f4f4', borderBottom: '1px solid #e0e0e0',
                  color: '#525252', letterSpacing: '0.06em', minWidth: `${330 + weeks.length * 110}px`,
                }}
              >
                <span>Assignee</span>
                {weeks.map(week => <span key={week.weekStart} className="text-right">{week.label}</span>)}
                <span className="text-right">Total</span>
              </div>

              {weeklyAssignees.map((assignee, idx) => {
                const isOpen = expandedTimeRow === assignee.assignee;
                const medalBg = idx < 3 ? `rgba(${idx === 0 ? '241,194,27' : idx === 1 ? '168,168,168' : '200,117,51'},0.06)` : '#ffffff';
                return (
                  <div key={assignee.assignee}>
                    <div
                      className="grid items-center px-5 py-3 cursor-pointer"
                      style={{
                        gridTemplateColumns: weekGridColumns,
                        borderBottom: '1px solid #e0e0e0',
                        background: isOpen ? '#edf5ff' : medalBg,
                        minWidth: `${330 + weeks.length * 110}px`,
                      }}
                      onClick={() => setExpandedTimeRow(isOpen ? null : assignee.assignee)}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="flex-shrink-0 flex items-center justify-center text-xs font-semibold"
                          style={{
                            width: 28, height: 28, borderRadius: 0,
                            background: idx < 3 ? `rgba(${idx === 0 ? '241,194,27' : idx === 1 ? '168,168,168' : '200,117,51'},0.2)` : 'rgba(15,98,254,0.1)',
                            color: idx < 3 ? (idx === 0 ? '#b45309' : idx === 1 ? '#525252' : '#7c3d11') : 'var(--interactive)',
                          }}
                        >
                          {initials(assignee.assignee)}
                        </div>
                        <span className="text-sm truncate" style={{ color: '#161616', fontWeight: idx < 3 ? 500 : 400 }}>{assignee.assignee}</span>
                      </div>
                      {assignee.weeklyTotals.map(total => (
                        <span key={`${assignee.assignee}-${total.weekStart}`} className="text-right text-sm" style={{ color: total.seconds > 0 ? '#161616' : '#a8a8a8' }}>
                          {total.seconds > 0 ? total.display : '-'}
                        </span>
                      ))}
                      <span className="text-right text-sm font-medium" style={{ color: '#161616' }}>{assignee.totalDisplay}</span>
                    </div>

                    {isOpen && (
                      <div style={{ background: '#f4f4f4', borderBottom: '1px solid #e0e0e0' }}>
                        <div
                          className="grid text-xs font-medium uppercase px-10 py-2"
                          style={{
                            gridTemplateColumns: '120px 130px 1fr 110px 90px',
                            color: '#6f6f6f', letterSpacing: '0.06em',
                            borderBottom: '1px solid #e0e0e0',
                          }}
                        >
                          <span>Week</span>
                          <span>Ticket</span>
                          <span>Summary</span>
                          <span className="text-right">Logged On</span>
                          <span className="text-right">Time</span>
                        </div>
                        {assignee.tickets.length === 0 ? (
                          <div className="px-10 py-4 text-sm" style={{ color: '#6f6f6f' }}>No logged tickets for this assignee.</div>
                        ) : assignee.tickets.map(ticket => {
                          const week = weeks.find(item => item.weekStart === ticket.weekStart);
                          return (
                            <div
                              key={`${ticket.key}-${ticket.started}-${ticket.timeSpentSeconds}`}
                              className="grid items-center px-10 py-2"
                              style={{ gridTemplateColumns: '120px 130px 1fr 110px 90px', borderBottom: '1px solid #e0e0e0', background: '#ffffff' }}
                            >
                              <span className="text-xs" style={{ color: '#525252' }}>{week?.label || ticket.weekStart}</span>
                              <span className="text-xs font-medium" style={{ fontFamily: 'IBM Plex Mono, Consolas, monospace', color: 'var(--interactive)' }}>{ticket.key}</span>
                              <span className="text-sm truncate pr-4" style={{ color: '#161616' }}>{ticket.summary}</span>
                              <span className="text-right text-xs" style={{ color: '#525252' }}>{ticket.started.slice(0, 10)}</span>
                              <span className="text-right text-xs" style={{ color: '#161616' }}>{ticket.timeSpent}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!loading && performers.length > 0 && (
        <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0 }}>
          <div className="px-5 py-4 flex items-center gap-3" style={{ borderBottom: '1px solid #e0e0e0' }}>
            <span className="material-symbols-outlined" style={{ color: 'var(--interactive)', fontSize: 20 }}>leaderboard</span>
            <div>
              <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>Leaderboard</h2>
              <p className="text-xs mt-0.5" style={{ color: '#6f6f6f' }}>Click a row to expand ticket details</p>
            </div>
          </div>

          <div
            className="grid text-xs font-medium uppercase px-5 py-2"
            style={{
              gridTemplateColumns: '48px 1fr 120px 140px 90px 90px',
              background: '#f4f4f4', borderBottom: '1px solid #e0e0e0',
              color: '#525252', letterSpacing: '0.06em',
            }}
          >
            <span>Rank</span>
            <span>Assignee</span>
            <span className="text-right">Tickets</span>
            <span className="text-right">Avg Cycle Time</span>
            <span className="text-right">Min</span>
            <span className="text-right">Max</span>
          </div>

          {performers.map((performer, idx) => {
            const rank = idx + 1;
            const isTop3 = rank <= 3;
            const isOpen = expandedRow === performer.assignee;
            const medalBg = isTop3 ? `rgba(${rank === 1 ? '241,194,27' : rank === 2 ? '168,168,168' : '200,117,51'},0.08)` : 'transparent';

            return (
              <div key={performer.assignee}>
                <div
                  className="grid items-center px-5 py-3 cursor-pointer"
                  style={{
                    gridTemplateColumns: '48px 1fr 120px 140px 90px 90px',
                    borderBottom: '1px solid #e0e0e0',
                    background: isOpen ? '#edf5ff' : medalBg,
                    transition: 'background 0.1s',
                  }}
                  onClick={() => setExpandedRow(isOpen ? null : performer.assignee)}
                  onMouseEnter={e => { if (!isOpen) (e.currentTarget as HTMLDivElement).style.background = '#f4f4f4'; }}
                  onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = isOpen ? '#edf5ff' : medalBg; }}
                >
                  <span style={{ fontSize: isTop3 ? 18 : 13, fontWeight: isTop3 ? 600 : 400, color: isTop3 ? MEDAL_COLORS[rank - 1] : '#525252' }}>
                    {rankIcon(rank)}
                  </span>

                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="flex-shrink-0 flex items-center justify-center text-xs font-semibold"
                      style={{
                        width: 28, height: 28, borderRadius: 0,
                        background: isTop3 ? `rgba(${rank === 1 ? '241,194,27' : rank === 2 ? '168,168,168' : '200,117,51'},0.2)` : 'rgba(15,98,254,0.1)',
                        color: isTop3 ? (rank === 1 ? '#b45309' : rank === 2 ? '#525252' : '#7c3d11') : 'var(--interactive)',
                      }}
                    >
                      {initials(performer.assignee)}
                    </div>
                    <span className="text-sm truncate" style={{ color: '#161616', fontWeight: isTop3 ? 500 : 400 }}>
                      {performer.assignee}
                    </span>
                  </div>

                  <div className="text-right">
                    <span
                      className="inline-block px-2 py-0.5 text-xs font-semibold"
                      style={{ background: isTop3 ? `rgba(${rank === 1 ? '241,194,27' : rank === 2 ? '168,168,168' : '200,117,51'},0.15)` : 'rgba(15,98,254,0.08)', color: isTop3 ? (rank === 1 ? '#b45309' : '#525252') : 'var(--interactive)', borderRadius: 0 }}
                    >
                      {performer.ticketsDelivered}
                    </span>
                  </div>

                  <div className="text-right text-sm" style={{ color: performer.avgCycleTimeDays !== null ? '#161616' : '#a8a8a8' }}>
                    {performer.avgCycleTimeDays !== null ? (
                      <span>
                        {performer.avgCycleTimeDays}
                        <span style={{ color: '#6f6f6f', fontSize: 11 }}> d</span>
                      </span>
                    ) : '-'}
                  </div>

                  <div className="text-right text-sm" style={{ color: '#24a148' }}>
                    {performer.minCycleTimeDays !== null ? `${performer.minCycleTimeDays}d` : '-'}
                  </div>

                  <div className="text-right text-sm" style={{ color: performer.maxCycleTimeDays !== null && performer.maxCycleTimeDays > 10 ? '#da1e28' : '#161616' }}>
                    {performer.maxCycleTimeDays !== null ? `${performer.maxCycleTimeDays}d` : '-'}
                  </div>
                </div>

                {isOpen && (
                  <div style={{ background: '#f4f4f4', borderBottom: '1px solid #e0e0e0' }}>
                    <div
                      className="grid text-xs font-medium uppercase px-10 py-2"
                      style={{
                        gridTemplateColumns: '140px 1fr 100px 100px',
                        color: '#6f6f6f', letterSpacing: '0.06em',
                        borderBottom: '1px solid #e0e0e0',
                      }}
                    >
                      <span>Ticket</span>
                      <span>Summary</span>
                      <span className="text-right">Resolved</span>
                      <span className="text-right">Cycle Time</span>
                    </div>
                    {performer.tickets.sort((a, b) => b.resolvedOn.localeCompare(a.resolvedOn)).map(ticket => (
                      <div
                        key={ticket.key}
                        className="grid items-center px-10 py-2"
                        style={{ gridTemplateColumns: '140px 1fr 100px 100px', borderBottom: '1px solid #e0e0e0', background: '#ffffff' }}
                      >
                        <span className="text-xs font-medium" style={{ fontFamily: 'IBM Plex Mono, Consolas, monospace', color: 'var(--interactive)' }}>
                          {ticket.key}
                        </span>
                        <span className="text-sm truncate pr-4" style={{ color: '#161616' }}>{ticket.summary}</span>
                        <span className="text-right text-xs" style={{ color: '#525252' }}>{ticket.resolvedOn}</span>
                        <span className="text-right text-xs" style={{ color: ticket.cycleTimeDays !== null ? '#161616' : '#a8a8a8' }}>
                          {ticket.cycleTimeDays !== null ? `${ticket.cycleTimeDays}d` : '-'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {reportError && (
        <div style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28', padding: '10px 16px', fontSize: 13, color: '#da1e28' }}>
          {reportError}
        </div>
      )}

      {dailyReport && (
        <DailyReportModal data={dailyReport} onClose={() => setDailyReport(null)} />
      )}


      {teamProductivityOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(22,22,22,0.45)' }}
          onClick={() => setTeamProductivityOpen(false)}
        >
          <div
            className="w-full max-w-[95vw] max-h-[90vh] overflow-hidden"
            style={{ background: '#ffffff', border: '1px solid #e0e0e0' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid #e0e0e0' }}>
              <div>
                <h2 className="text-base font-semibold" style={{ color: '#161616' }}>Team Productivity</h2>
                <p className="text-xs mt-1" style={{ color: '#6f6f6f' }}>
                  {teamProductivity?.projectName || data?.projectName || weeklyTime?.projectName || 'Selected project'}
                </p>
              </div>
              <button
                onClick={() => setTeamProductivityOpen(false)}
                className="flex items-center justify-center"
                style={{ width: 32, height: 32, border: '1px solid #e0e0e0', background: '#ffffff', color: '#525252' }}
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="px-6 py-4 space-y-4" style={{ maxHeight: 'calc(90vh - 73px)', overflowY: 'auto' }}>
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label className="block text-xs font-medium uppercase mb-1" style={{ color: '#525252', letterSpacing: '0.06em' }}>From</label>
                  <input
                    type="date"
                    value={teamProductivityFrom}
                    onChange={e => setTeamProductivityFrom(e.target.value)}
                    className="px-3 py-2 text-sm"
                    style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium uppercase mb-1" style={{ color: '#525252', letterSpacing: '0.06em' }}>To</label>
                  <input
                    type="date"
                    value={teamProductivityTo}
                    onChange={e => setTeamProductivityTo(e.target.value)}
                    className="px-3 py-2 text-sm"
                    style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }}
                  />
                </div>
                <button
                  onClick={() => loadTeamProductivity(teamProductivityFrom, teamProductivityTo)}
                  disabled={teamProductivityLoading || !teamProductivityFrom || !teamProductivityTo}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    padding: '8px 16px', fontSize: 13, fontWeight: 500,
                    background: 'var(--interactive)', color: '#ffffff',
                    border: 'none', borderRadius: 0,
                    cursor: teamProductivityLoading ? 'not-allowed' : 'pointer',
                    opacity: teamProductivityLoading ? 0.6 : 1,
                  }}
                >
                  <span className="material-symbols-outlined text-sm">query_stats</span>
                  {teamProductivityLoading ? 'Applying...' : 'Apply'}
                </button>

                <button
                  onClick={exportTeamProductivityExcel}
                  disabled={teamProductivityLoading || !teamProductivity || teamProductivity.rows.length === 0}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    padding: '8px 16px', fontSize: 13, fontWeight: 500,
                    background: '#ffffff', color: '#161616',
                    border: '1px solid #c6c6c6', borderRadius: 0,
                    cursor: teamProductivityLoading || !teamProductivity || teamProductivity.rows.length === 0 ? 'not-allowed' : 'pointer',
                    opacity: teamProductivityLoading || !teamProductivity || teamProductivity.rows.length === 0 ? 0.6 : 1,
                  }}
                >
                  <span className="material-symbols-outlined text-sm">download</span>
                  Export Excel
                </button>
              </div>

              {teamProductivityError && (
                <div style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28', padding: '10px 16px', fontSize: 13, color: '#da1e28' }}>
                  {teamProductivityError}
                </div>
              )}

              {teamProductivityLoading ? (
                <div style={{ background: '#f4f4f4', padding: 24, textAlign: 'center', color: '#6f6f6f' }}>
                  Generating team productivity report...
                </div>
              ) : teamProductivity && teamProductivity.rows.length === 0 ? (
                <div style={{ background: '#f4f4f4', padding: 24, textAlign: 'center', color: '#6f6f6f' }}>
                  No productivity data found for this date range.
                </div>
              ) : teamProductivity ? (
                <div className="overflow-x-auto" style={{ border: '1px solid #e0e0e0' }}>
                  <table className="min-w-full text-sm" style={{ borderCollapse: 'collapse', minWidth: 2200 }}>
                    <thead style={{ background: '#f4f4f4' }}>
                      <tr>
                        {[
                          'Name', 'Role', 'Total Points (Story + Bug + Task + Defect)', 'Story Count', 'Story Defect Count', 'Prod Bug Count', 'Task Count',
                          'Avg. Ticket Cycle Time', 'Median Ticket Cycle Time', 'PRs Created', 'PRs Merged', 'Total Comments Recd. Excl. Self',
                          'Avg. Comments/PR Excl. Self', 'Total Commits', 'PR Changes Requested by Reviewer', 'Avg. PR Cycle Time', 'Median PR Cycle Time',
                        ].map(header => (
                          <th key={header} className="text-left px-3 py-2 text-xs font-medium uppercase" style={{ color: '#525252', letterSpacing: '0.05em', borderBottom: '1px solid #e0e0e0', whiteSpace: 'nowrap' }}>
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {teamProductivity.rows.map(row => (
                        <tr key={row.name} style={{ borderBottom: '1px solid #e0e0e0' }}>
                          <td className="px-3 py-2" style={{ color: '#161616', fontWeight: 500 }}>{row.name}</td>
                          <td className="px-3 py-2" style={{ color: '#525252' }}>{row.role || '-'}</td>
                          <td className="px-3 py-2">{row.totalPoints}</td>
                          <td className="px-3 py-2">{row.storyCount}</td>
                          <td className="px-3 py-2">{row.storyDefectCount}</td>
                          <td className="px-3 py-2">{row.prodBugCount}</td>
                          <td className="px-3 py-2">{row.taskCount}</td>
                          <td className="px-3 py-2">{row.avgTicketCycleTime ?? '-'}</td>
                          <td className="px-3 py-2">{row.medianTicketCycleTime ?? '-'}</td>
                          <td className="px-3 py-2">{row.prsCreated}</td>
                          <td className="px-3 py-2">{row.prsMerged}</td>
                          <td className="px-3 py-2">{row.totalCommentsReceivedExclSelf}</td>
                          <td className="px-3 py-2">{row.avgCommentsPerPrExclSelf ?? '-'}</td>
                          <td className="px-3 py-2">{row.totalCommits}</td>
                          <td className="px-3 py-2">{row.prChangesRequestedByReviewer}</td>
                          <td className="px-3 py-2">{row.avgPrCycleTime ?? '-'}</td>
                          <td className="px-3 py-2">{row.medianPrCycleTime ?? '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
