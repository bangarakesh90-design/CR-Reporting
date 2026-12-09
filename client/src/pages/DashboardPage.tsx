import { useState, useEffect, useCallback, useRef } from 'react';
import { useChatbot } from '../contexts/ChatbotContext';
import type { DoneAssignee } from '../api';
import * as api from '../api';
import type { DashboardData } from '../types';
import WorkItemsTable from '../components/dashboard/WorkItemsTable';
import ReleaseTicketList from '../components/dashboard/ReleaseTicketList';
import ReleaseBurndownChart from '../components/dashboard/ReleaseBurndownChart';
import BouncedRateModal from '../components/dashboard/BouncedRateModal';
import SprintBurndownChart from '../components/dashboard/SprintBurndownChart';
import DoneSummaryCard from '../components/dashboard/DoneSummaryCard';
import CycleTimePopup from '../components/dashboard/CycleTimePopup';
import ExportMenu from '../components/dashboard/ExportMenu';
import EtaReportButton from '../components/dashboard/EtaReportButton';
import EmailModal from '../components/dashboard/EmailModal';
import CycleTimeReportModal from '../components/dashboard/CycleTimeReportModal';
import TeamAvailabilityModal from '../components/dashboard/TeamAvailabilityModal';
import { useAuth } from '../contexts/AuthContext';
import { openDailyReportTab } from '../utils/dailyReport';
import type { DashboardChatData, DashboardTicket } from '../chatbot/registry';

interface Props {
  projectId: number | null;
  projectIds?: number[];
}

export default function DashboardPage({ projectId, projectIds = [] }: Props) {
  const releaseName = 'Cloudasset Phase 1';
  const { isRole } = useAuth();
  const { setPageContext } = useChatbot();
  const [doneCtx, setDoneCtx] = useState<{ total: number; assignees: DoneAssignee[]; from: string; to: string } | null>(null);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [showBurndown, setShowBurndown] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [showTeamAvailability, setShowTeamAvailability] = useState(false);
  const [showCycleTime, setShowCycleTime] = useState(false);
  const [showBouncedRate, setShowBouncedRate] = useState(false);
  const [showCycleReport, setShowCycleReport] = useState(false);
  const [kanbanAssigneeFilter, setKanbanAssigneeFilter] = useState<string>('__all__');
  const [kanbanStatusFilter, setKanbanStatusFilter] = useState<string>('__all__');
  const dashboardRef = useRef<HTMLDivElement>(null);

  const fetchDashboard = useCallback(async (id: number, forceRefresh = false) => {
    setLoading(true);
    setError('');
    try {
      const activeIds = projectIds.length > 0 ? projectIds : [id];
      const res = activeIds.length > 1
        ? await api.getMultiDashboard(activeIds)
        : await api.getDashboard(id, forceRefresh);
      setData(res.data);
      setKanbanAssigneeFilter('__all__');
      setKanbanStatusFilter('__all__');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [projectIds]);

  useEffect(() => {
    setShowBouncedRate(false);
    setShowCycleReport(false);
    if (projectIds.length > 1) {
      fetchDashboard(projectIds[0]);
    } else if (projectId) {
      fetchDashboard(projectId);
    }
  }, [projectId, projectIds.join(','), fetchDashboard]);

  useEffect(() => {
    if (!data) { setPageContext(null); return; }
    const items = data.activeSprintItems?.length > 0 ? data.activeSprintItems : (data.kanbanItems || []);
    const byStatus: Record<string, number> = {};
    for (const item of items) byStatus[item.status] = (byStatus[item.status] || 0) + 1;
    const byAssignee: Record<string, number> = {};
    for (const item of items) if (item.assignee) byAssignee[item.assignee] = (byAssignee[item.assignee] || 0) + 1;

    const lines: string[] = [
      `Project type: ${data.projectType}`,
      `Team size: ${data.teamSize}`,
    ];
    if (data.activeSprintName) lines.push(`Active sprint: ${data.activeSprintName}`);
    if (data.nextSprintName) lines.push(`Next sprint: ${data.nextSprintName}`);
    lines.push(`\nActive/current items (${items.length} total):`);
    Object.entries(byStatus).sort((a, b) => b[1] - a[1]).forEach(([s, c]) => lines.push(`  ${s}: ${c}`));
    if (Object.keys(byAssignee).length > 0) {
      lines.push(`\nWorkload by assignee (active items):`);
      Object.entries(byAssignee).sort((a, b) => b[1] - a[1]).slice(0, 10).forEach(([name, c]) => lines.push(`  ${name}: ${c} ticket${c !== 1 ? 's' : ''}`));
    }

    if (doneCtx) {
      lines.push(`\nDone This Period (${doneCtx.from} to ${doneCtx.to}): ${doneCtx.total} ticket${doneCtx.total !== 1 ? 's' : ''} completed`);
      doneCtx.assignees.forEach(a => lines.push(`  ${a.displayName}: ${a.count} ticket${a.count !== 1 ? 's' : ''}`));
    }

    // Per-ticket details with cycle time and time logged (same formula as WorkItemsTable)
    let totalLoggedSeconds = 0;
    const ticketRows: DashboardTicket[] = items.map(item => {
      const startTs = (item.cycleStartDate ?? item.inProgressDate)
        ? new Date((item.cycleStartDate ?? item.inProgressDate)!).getTime()
        : item.createdDate ? new Date(item.createdDate).getTime() : null;
      const cycleTimeDays = startTs !== null
        ? Math.max(0, Math.floor((Date.now() - startTs) / 86_400_000))
        : null;
      const loggedSecs = item.timeTracking?.timeSpentSeconds ?? 0;
      totalLoggedSeconds += loggedSecs;
      const loggedHours = +(loggedSecs / 3600).toFixed(2);
      return {
        key: item.key, summary: item.summary, status: item.status,
        assignee: item.assignee, cycleTimeDays, loggedHours,
        storyPoints: item.storyPoints, priority: item.priority,
        isBlocked: item.isBlocked, spillover: item.spillover,
      };
    }).sort((a, b) => (b.cycleTimeDays ?? -1) - (a.cycleTimeDays ?? -1));
    const totalLoggedHours = +(totalLoggedSeconds / 3600).toFixed(2);

    if (items.length > 0) {
      lines.push(`\nTotal hours logged (all active tickets): ${totalLoggedHours}h`);
      lines.push(`Tickets (sorted by cycle time desc):`);
      ticketRows.slice(0, 25).forEach(t => {
        const ct = t.cycleTimeDays !== null ? `${t.cycleTimeDays}d` : '-';
        const flags = t.isBlocked ? '[BLOCKED]' : '';
        const title = t.summary.length > 50 ? t.summary.slice(0, 50) + '…' : t.summary;
        lines.push(`  ${t.key}${flags} ${t.assignee} ct:${ct} lg:${t.loggedHours}h pts:${t.storyPoints || 0} [${t.status}] ${title}`);
      });
    }

    if (data.epics?.length > 0) {
      lines.push(`\nEpics (${data.epics.length}):`);
      data.epics.slice(0, 8).forEach(e => {
        const pct = e.totalStories > 0 ? Math.round((e.completedStories / e.totalStories) * 100) : 0;
        lines.push(`  ${e.summary}: ${e.completedStories}/${e.totalStories} stories (${pct}% done, status: ${e.status})`);
      });
    }

    const sprintHealth = data.activeSprintMeta ? {
      committedPoints: data.activeSprintMeta.committedPoints,
      completedPoints: data.activeSprintMeta.completedPoints,
      blocked: items.filter(i => i.isBlocked).length,
      carriedOver: items.filter(i => i.spillover).length,
      showStoppers: items.filter(i => i.priority.toLowerCase().includes('stopper') || i.priority.toLowerCase() === 'critical').length,
    } : null;

    const chatData: DashboardChatData = {
      projectName: data.projectName,
      teamSize: data.teamSize,
      activeSprintName: data.activeSprintName || undefined,
      tickets: ticketRows,
      totalLoggedHours,
      byStatus,
      byAssignee,
      doneThisPeriod: doneCtx ? { total: doneCtx.total, from: doneCtx.from, to: doneCtx.to, assignees: doneCtx.assignees.map(a => ({ displayName: a.displayName, count: a.count })) } : null,
      epics: (data.epics || []).map(e => ({ summary: e.summary, completedStories: e.completedStories, totalStories: e.totalStories, status: e.status })),
      sprintHealth,
      releases: (data.releaseBurndowns || []).map(r => ({ name: r.name, totalTickets: r.totalTickets, completedTickets: r.completedTickets })),
    };

    setPageContext({ pageName: 'Dashboard', projectName: data.projectName, summary: lines.join('\n'), data: chatData });
    return () => setPageContext(null);
  }, [data, doneCtx, setPageContext]);

  async function handleRefresh() {
    if (syncing) return;
    setSyncing(true);
    try {
      if (projectIds.length > 1) {
        // For multi-project, re-fetch combined without syncing individually
        await fetchDashboard(projectIds[0]);
      } else if (projectId) {
        await api.syncProject(projectId);
        await fetchDashboard(projectId, true);
      }
    } finally {
      setSyncing(false);
    }
  }

  if (!projectId) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-gray-400">
        <span className="material-symbols-outlined text-6xl mb-4">dashboard</span>
        <p className="text-lg font-medium">No project selected</p>
        <p className="text-sm mt-1">Select a project from the top bar to view its dashboard</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-gray-400">
        <svg className="animate-spin h-10 w-10 text-primary mb-4" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
        </svg>
        <p className="text-sm">Loading dashboard…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-error">
        <span className="material-symbols-outlined text-5xl mb-3">error_outline</span>
        <p className="font-semibold">{error}</p>
        <button onClick={() => fetchDashboard(projectId)} className="mt-4 text-sm text-primary hover:underline">
          Try again
        </button>
      </div>
    );
  }

  if (!data) return null;

  const formattedDate = data.lastRefreshed
    ? new Date(data.lastRefreshed).toLocaleString()
    : 'Never';

  // For iTrak-WebDispatch only, filter to Phase 1 epics; all other projects show all epics
  const isITrak = data.projectName.toLowerCase().includes('itrak');
  const visibleEpics = isITrak
    ? data.epics.filter(e => e.summary.toLowerCase().includes('phase 1'))
    : data.epics;

  // Sort epics descending by completion % (100% first)
  const sortedEpics = [...visibleEpics].sort((a, b) => {
    const pctA = a.totalStories > 0 ? (a.completedStories / a.totalStories) : 0;
    const pctB = b.totalStories > 0 ? (b.completedStories / b.totalStories) : 0;
    return pctB - pctA;
  });

  const isKanban = data.projectType === 'kanban';
  const doneStatuses = new Set(['done', 'closed', 'resolved', 'complete', 'completed']);
  // Hidden in the default (All Statuses) view; still available by picking them in the status filter.
  const hiddenByDefaultStatuses = new Set(['to do', 'selected for development', "won't fix", 'wont fix', 'will not fix', "won't do", 'wont do', 'will not do']);

  return (
    <div className="space-y-6">
      {showBouncedRate && <BouncedRateModal key={projectId} projectId={projectId} initialRelease={data.releaseBurndowns?.[0]} onClose={() => setShowBouncedRate(false)} />}
      {showEmail && projectId && (
        <EmailModal
          projectName={data.projectName}
          data={data}
          sortedEpics={sortedEpics}
          onClose={() => setShowEmail(false)}
        />
      )}
      {showCycleReport && (
        <CycleTimeReportModal
          items={isKanban ? (data.kanbanItems || []) : [...data.activeSprintItems]}
          projectName={data.projectName}
          sourceLabel={isKanban ? 'Kanban board' : (data.activeSprintName || 'Active sprint')}
          onClose={() => setShowCycleReport(false)}
        />
      )}
      {showCycleTime && (
        <CycleTimePopup
          items={data.activeSprintItems}
          onClose={() => setShowCycleTime(false)}
        />
      )}
      {showTeamAvailability && projectId && (
        <TeamAvailabilityModal
          projectId={projectId}
          teamMembers={data.configuredAssignees.length > 0 ? data.configuredAssignees : Array.from(new Set(data.activeSprintItems.map(item => item.assignee).filter(name => name && name !== 'Unassigned'))).sort()}
          onClose={() => setShowTeamAvailability(false)}
        />
      )}
      {/* Header */}
      <div className="flex flex-wrap gap-4 items-start justify-between">
        <div>
          <h1 className="text-xl font-normal" style={{ color: '#161616' }}>{data.projectName}</h1>
          <div className="flex items-center gap-2 mt-1">
            <span className="material-symbols-outlined text-sm" style={{ color: '#6f6f6f' }}>schedule</span>
            <p className="text-xs" style={{ color: '#525252' }}>
              Last refreshed: {formattedDate}
              {data.fromCache && <span className="ml-2 font-medium" style={{ color: 'var(--interactive)' }}>(cached)</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCycleReport(true)}
            disabled={data.unconfigured}
            className="flex items-center gap-2 px-4 text-sm disabled:opacity-50"
            style={{ minHeight: '40px', background: '#ffffff', border: '1px solid #e0e0e0', color: '#161616' }}
            title="See who is slow on tickets, and by how much"
          >
            <span className="material-symbols-outlined text-base">timer</span>
            Cycle Time Report
          </button>
          <button type="button" onClick={() => setShowBouncedRate(true)} disabled={data.unconfigured} className="flex items-center gap-2 px-4 text-sm disabled:opacity-50" style={{ minHeight: '40px', background: '#ffffff', border: '1px solid #e0e0e0', color: '#161616' }}>
            Bounced Rate
          </button>
          <ExportMenu dashboardRef={dashboardRef} data={data} sortedEpics={sortedEpics} />
          <EtaReportButton data={data} />
          {isRole('superuser', 'admin') && (
            <button
              onClick={() => setShowTeamAvailability(true)}
              className="flex items-center gap-2 px-4 text-sm font-normal transition-colors"
              style={{ minHeight: '40px', background: '#ffffff', border: '1px solid #e0e0e0', color: '#161616', borderRadius: 0 }}
              onMouseEnter={e => (e.currentTarget.style.background = '#f4f4f4')}
              onMouseLeave={e => (e.currentTarget.style.background = '#ffffff')}
              title="Configure team availability"
            >
              <span className="material-symbols-outlined text-base">group</span>
              Team Availability
            </button>
          )}
          <button
            onClick={() => setShowEmail(true)}
            className="flex items-center gap-2 px-4 text-sm font-normal transition-colors"
            style={{ minHeight: '40px', background: '#ffffff', border: '1px solid #e0e0e0', color: '#161616', borderRadius: 0 }}
            onMouseEnter={e => (e.currentTarget.style.background = '#f4f4f4')}
            onMouseLeave={e => (e.currentTarget.style.background = '#ffffff')}
            title="Email dashboard report"
          >
            <span className="material-symbols-outlined text-base">mail</span>
            Email
          </button>
          {isRole('superuser', 'admin') && (
            <button
              onClick={handleRefresh}
              disabled={syncing}
              className="flex items-center gap-2 px-4 text-white text-sm font-normal transition-colors"
              style={{ minHeight: '40px', background: syncing ? 'rgba(15,98,254,0.5)' : 'var(--interactive)', border: 'none', borderRadius: 0, cursor: syncing ? 'not-allowed' : 'pointer' }}
              onMouseEnter={e => { if (!syncing) e.currentTarget.style.background = 'var(--interactive-hover)'; }}
              onMouseLeave={e => { if (!syncing) e.currentTarget.style.background = 'var(--interactive)'; }}
            >
              <span className={`material-symbols-outlined text-base ${syncing ? 'animate-spin' : ''}`}>refresh</span>
              {syncing ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
        </div>
      </div>

      {/* Dashboard content — captured for export */}
      <div ref={dashboardRef} className="space-y-6">
      {data.unconfigured && (
        <div className="p-5 flex items-start gap-3" style={{ background: '#edf5ff', borderLeft: '4px solid var(--interactive)' }}>
          <span className="material-symbols-outlined text-2xl" style={{ color: 'var(--interactive)' }}>info</span>
          <div>
            <h4 className="font-semibold text-sm" style={{ color: '#161616' }}>Jira not configured</h4>
            <p className="text-sm mt-1" style={{ color: '#525252' }}>
              This project doesn't have Jira connection details set up yet.
              {isRole('superuser', 'admin') && ' Go to Project Settings to configure the Jira integration.'}
            </p>
          </div>
        </div>
      )}

      {/* Epic Report + Done This Period */}
      {!data.unconfigured && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Done This Period */}
          <DoneSummaryCard
            projectIds={projectIds.length > 0 ? projectIds : (projectId ? [projectId] : [])}
            teamSize={data.teamSize ?? 0}
            onDoneDataLoaded={(total, assignees, from, to) => setDoneCtx({ total, assignees, from, to })}
          />

          {/* Release Tickets */}
          <div className="p-5" style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>Release Burndown</h2>
              <span className="text-xs whitespace-nowrap" style={{ color: '#6f6f6f' }}>
                {releaseName}: {data.releaseTickets.length} item{data.releaseTickets.length !== 1 ? 's' : ''}
              </span>
            </div>
            {data.releaseError && <p role="alert" className="text-sm mb-3 text-error">{data.releaseError}</p>}
            {(data.releaseBurndowns || []).map(release => <ReleaseBurndownChart key={release.id} release={release} projectIds={projectIds.length > 0 ? projectIds : (projectId ? [projectId] : [])} />)}
            {!(data.releaseBurndowns || []).length && (
              <ReleaseBurndownChart projectIds={projectIds.length > 0 ? projectIds : (projectId ? [projectId] : [])} />
            )}
            {!(data.releaseBurndowns || []).length && !data.releaseError && (
              <p className="text-sm text-gray-400 italic">No {releaseName} release found in the selected projects.</p>
            )}
            {data.releaseTickets.length > 0 && (
              <details className="mt-4" style={{ borderTop: '1px solid #e0e0e0' }}>
                <summary className="text-xs py-3 cursor-pointer" style={{ color: 'var(--interactive)' }}>View {releaseName} tickets ({data.releaseTickets.length})</summary>
                <div className="overflow-y-auto max-h-72 pr-1">
                  <ReleaseTicketList releaseName={releaseName} tickets={data.releaseTickets} />
                </div>
              </details>
            )}
          </div>
        </div>
      )}

      {/* Active Sprint — Scrum only */}
      {!data.unconfigured && !isKanban && (
        <div className="overflow-hidden" style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
          <div className="px-5 py-4" style={{ borderBottom: '1px solid #e0e0e0' }}>
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-lg" style={{ color: 'var(--interactive)' }}>sprint</span>
              <div className="flex-1 min-w-0 flex items-center gap-2">
                <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>
                  Active Sprint
                  {data.activeSprintName && (
                    <span className="ml-2 text-xs font-normal" style={{ color: '#525252' }}>— {data.activeSprintName}</span>
                  )}
                </h2>
                <button
                  onClick={() => openDailyReportTab(
                    data.activeSprintName || 'Active Sprint',
                    data.projectName,
                    data.activeSprintItems,
                    data.activeSprintMeta
                  )}
                  title="Open Daily Report in new tab"
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-normal flex-shrink-0 transition-colors"
                  style={{ background: 'rgba(15,98,254,0.1)', color: 'var(--interactive)', borderRadius: 0, border: '1px solid rgba(15,98,254,0.3)' }}
                >
                  <span className="material-symbols-outlined" style={{fontSize:'13px'}}>open_in_new</span>
                  Daily Report
                </button>
              </div>
              <div className="flex items-center gap-3 flex-wrap justify-end">
                {/* Points committed vs completed — superuser only */}
                {isRole('superuser') && data.activeSprintMeta && (
                  <div className="relative flex items-center gap-1">
                    <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 font-medium" style={{ background: 'rgba(241,194,27,0.15)', color: '#684e00', borderRadius: 0 }}>
                      <span className="material-symbols-outlined" style={{fontSize:'13px'}}>target</span>
                      {data.activeSprintMeta.completedPoints} / {data.activeSprintMeta.committedPoints} pts
                    </span>
                    <button
                      onClick={() => setShowCycleTime(v => !v)}
                      title="View cycle time"
                      className={`p-1 transition-colors`}
                      style={{ color: showCycleTime ? 'var(--interactive)' : '#6f6f6f', background: 'transparent', border: 'none' }}
                    >
                      <span className="material-symbols-outlined" style={{fontSize:'16px'}}>timer</span>
                    </button>
                  </div>
                )}
                {/* Sprint end date — superuser only */}
                {isRole('superuser') && data.activeSprintMeta?.endDate && (() => {
                  const end = new Date(data.activeSprintMeta!.endDate!);
                  const today = new Date();
                  const endLabel = end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

                  // Count business days (Mon–Fri) between today and sprint end, excluding weekends
                  function countBizDays(from: Date, to: Date): number {
                    let count = 0;
                    const cur = new Date(from);
                    cur.setHours(0, 0, 0, 0);
                    const target = new Date(to);
                    target.setHours(0, 0, 0, 0);
                    const sign = target >= cur ? 1 : -1;
                    while (cur.getTime() !== target.getTime()) {
                      cur.setDate(cur.getDate() + sign);
                      const d = cur.getDay();
                      if (d !== 0 && d !== 6) count += sign;
                    }
                    return count;
                  }

                  const daysLeft = countBizDays(today, end);
                  const daysColor = daysLeft > 3 ? 'text-green-600' : daysLeft > 0 ? 'text-amber-600' : 'text-red-600';
                  const daysText = daysLeft > 0 ? `${daysLeft}d left` : daysLeft === 0 ? 'ends today' : `${Math.abs(daysLeft)}d overdue`;
                  return (
                    <>
                      <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                        <span className="material-symbols-outlined" style={{fontSize:'13px'}}>event</span>
                        Ends {endLabel}
                      </span>
                      <span className={`inline-flex items-center gap-1 text-xs font-medium ${daysColor}`}>
                        <span className="material-symbols-outlined" style={{fontSize:'13px'}}>hourglass_bottom</span>
                        {daysText}
                      </span>
                    </>
                  );
                })()}
                {/* Spillover notice */}
                {data.activeSprintItems.some(i => i.spillover) && (
                  <span className="inline-flex items-center gap-1 text-xs text-amber-600">
                    <span className="material-symbols-outlined" style={{fontSize:'14px'}}>history</span>
                    carried over
                  </span>
                )}
                {isRole('superuser') && <span className="text-xs text-gray-400 whitespace-nowrap">{data.activeSprintItems.length} items</span>}
                  {/* Burndown toggle */}
                  {data.activeSprintMeta && (
                    <button
                      onClick={() => setShowBurndown(v => !v)}
                      title={showBurndown ? 'Hide burndown chart' : 'Show burndown chart'}
                      className="p-1 transition-colors"
                      style={{ color: showBurndown ? 'var(--interactive)' : '#6f6f6f', background: 'transparent', border: 'none' }}
                    >
                      <span className="material-symbols-outlined" style={{fontSize:'20px'}}>show_chart</span>
                    </button>
                  )}
              </div>
            </div>
            {/* Sprint Health */}
            {data.activeSprintMeta && (() => {
              const meta = data.activeSprintMeta!;
              const committedPts = meta.committedPoints;
              const completedPts = meta.completedPoints;
              const remainingPts = Math.max(0, committedPts - completedPts);
              const workPct = committedPts > 0 ? Math.round((completedPts / committedPts) * 100) : 0;
              const barPct = committedPts > 0 ? Math.min(100, Math.round((remainingPts / committedPts) * 100)) : 0;

              let timeElapsedPct = 0;
              if (meta.startDate && meta.endDate) {
                const start = new Date(meta.startDate).getTime();
                const end   = new Date(meta.endDate).getTime();
                const now   = Date.now();
                timeElapsedPct = Math.min(100, Math.max(0, Math.round(((now - start) / (end - start)) * 100)));
              }

              const showStoppers = data.activeSprintItems.filter(i =>
                i.priority.toLowerCase().includes('stopper') || i.priority.toLowerCase() === 'critical'
              ).length;
              const blocked     = data.activeSprintItems.filter(i => i.isBlocked).length;
              const carriedOver = data.activeSprintItems.filter(i => i.spillover).length;

              const statCell = (label: string, value: string | number, warn = false) => (
                <div key={label} className="flex flex-col items-center gap-0.5">
                  <span className={`text-base font-bold ${warn ? 'text-red-600' : 'text-gray-800'}`}>{value}</span>
                  <span className="text-[11px] text-gray-400 leading-tight text-center">{label}</span>
                </div>
              );

              return (
                <div className="mt-4 pt-3" style={{ borderTop: '1px solid #e0e0e0' }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold" style={{ color: '#525252' }}>
                      Overall sprint progress <span className="font-normal" style={{ color: '#6f6f6f' }}>(story point estimate)</span>
                    </span>
                  </div>
                  {/* Progress bar - Carbon style */}
                  <div className="relative h-9 flex items-center px-3 mb-3 overflow-hidden" style={{ background: 'rgba(241,194,27,0.1)', border: '1px solid rgba(241,194,27,0.4)' }}>
                    <div
                      className="absolute left-0 top-0 h-full transition-all duration-500"
                      style={{ width: `${barPct}%`, background: 'rgba(241,194,27,0.4)' }}
                    />
                    <span className="relative text-sm font-semibold" style={{ color: '#684e00' }}>
                      {remainingPts} <span className="font-normal text-xs">pts remaining</span>
                    </span>
                    <span className="relative ml-auto text-xs font-medium" style={{ color: '#684e00' }}>{workPct}% complete</span>
                  </div>
                  {/* Stats row */}
                  <div className="grid grid-cols-5 gap-2 px-1">
                    {statCell('Time elapsed',  `${timeElapsedPct}%`)}
                    {statCell('Work complete', `${workPct}%`)}
                    {statCell('Carried over',  carriedOver, carriedOver > 0)}
                    {statCell('Show Stoppers', showStoppers, showStoppers > 0)}
                    {statCell('Blocked',       blocked, blocked > 0)}
                  </div>
                </div>
              );
            })()}

            {/* Burndown chart panel */}
            {showBurndown && data.activeSprintMeta && (
              <div className="mt-4 pt-4" style={{ borderTop: '1px solid #e0e0e0' }}>
                <SprintBurndownChart meta={data.activeSprintMeta} />
              </div>
            )}
          </div>
          <WorkItemsTable items={data.activeSprintItems} showSpillover={true} etaStorageKey={`cr-dashboard-eta:${projectId}:active`} />
        </div>
      )}

      {/* Kanban Active Tickets — Kanban only */}
      {!data.unconfigured && isKanban && (() => {
        const allItems = data.kanbanItems || [];
        // Unique assignees and statuses sorted alphabetically
        const assignees = Array.from(
          new Set((data.configuredAssignees?.length ? data.configuredAssignees : allItems.map(i => i.assignee)).filter(Boolean))
        ).sort();
        const selectedStatuses = data.selectedReportStatuses || [];
        const statuses = Array.from(new Set([...allItems.map(i => i.status), ...selectedStatuses, 'In Progress', 'Done']
          .filter(Boolean).map(s => s.trim().toLowerCase() === 'in progress' ? 'In Progress' : s))).sort((a, b) => a.localeCompare(b));
        const filteredItems = allItems
          .filter(i => kanbanAssigneeFilter === '__all__' || i.assignee === kanbanAssigneeFilter)
          .filter(i => {
            if (kanbanStatusFilter !== '__all__') return i.status.trim().toLowerCase() === kanbanStatusFilter.trim().toLowerCase();
            const status = i.status.trim().toLowerCase();
            return !doneStatuses.has(status) && !hiddenByDefaultStatuses.has(status);
          });
        return (
        <div className="overflow-hidden" style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
          <div className="px-5 py-4 flex flex-wrap items-center gap-3" style={{ borderBottom: '1px solid #e0e0e0' }}>
            <span className="material-symbols-outlined text-lg" style={{ color: 'var(--interactive)' }}>view_kanban</span>
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>Active Tickets</h2>
              <p className="text-xs mt-0.5" style={{ color: '#6f6f6f' }}>
                {kanbanStatusFilter !== '__all__'
                  ? `Showing ${kanbanStatusFilter} tickets.`
                  : `Showing active tickets. To Do, Selected for Development, Won't Fix, Won't Do and Done are hidden; pick them in the status filter to see them.`}
              </p>
            </div>
            {/* Assignee filter */}
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-base" style={{ color: '#6f6f6f' }}>person_search</span>
              <select
                value={kanbanAssigneeFilter}
                onChange={e => setKanbanAssigneeFilter(e.target.value)}
                className="px-2 py-1 text-sm"
                style={{ border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', borderRadius: 0, outline: 'none' }}
              >
                <option value="__all__">All Assignees</option>
                {assignees.map(a => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
            {/* Status filter */}
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-base" style={{ color: '#6f6f6f' }}>filter_list</span>
              <select
                value={kanbanStatusFilter}
                onChange={e => setKanbanStatusFilter(e.target.value)}
                className="px-2 py-1 text-sm"
                style={{ border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', borderRadius: 0, outline: 'none' }}
              >
                <option value="__all__">All Statuses</option>
                {statuses.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <span className="text-xs whitespace-nowrap" style={{ color: '#6f6f6f' }}>{filteredItems.length} item{filteredItems.length !== 1 ? 's' : ''}</span>
          </div>
          <WorkItemsTable items={filteredItems} showSpillover={false} showEta={false} etaStorageKey={`cr-dashboard-eta:${projectId}:kanban`} />
        </div>
        );
      })()}

      {/* Next Sprint Backlog — Scrum only */}
      {!data.unconfigured && !isKanban && (
        <div className="overflow-hidden" style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
          <div className="px-5 py-4 flex items-center gap-3" style={{ borderBottom: '1px solid #e0e0e0' }}>
            <span className="material-symbols-outlined text-lg" style={{ color: '#0043ce' }}>pending_actions</span>
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>
                Next Sprint Backlog
                {data.nextSprintName && (
                  <span className="ml-2 text-xs font-normal" style={{ color: '#525252' }}>— {data.nextSprintName}</span>
                )}
              </h2>
            </div>
            <span className="text-xs whitespace-nowrap" style={{ color: '#6f6f6f' }}>{data.nextSprintItems.length} items</span>
          </div>
          <WorkItemsTable items={data.nextSprintItems} etaStorageKey={`cr-dashboard-eta:${projectId}:next`} />
        </div>
      )}
      </div>{/* end dashboardRef */}
    </div>
  );
}



