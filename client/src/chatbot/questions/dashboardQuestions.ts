import type { ChatQuestionDef, ResponseBlock } from '../types';

export interface DashboardTicket {
  key: string;
  summary: string;
  status: string;
  assignee: string;
  cycleTimeDays: number | null;
  loggedHours: number;
  storyPoints: number;
  priority: string;
  isBlocked: boolean;
  spillover: boolean;
}

export interface DashboardChatData {
  projectName: string;
  teamSize: number;
  activeSprintName?: string;
  tickets: DashboardTicket[];
  totalLoggedHours: number;
  byStatus: Record<string, number>;
  byAssignee: Record<string, number>;
  doneThisPeriod: { total: number; from: string; to: string; assignees: Array<{ displayName: string; count: number }> } | null;
  epics: Array<{ summary: string; completedStories: number; totalStories: number; status: string }>;
  sprintHealth: { committedPoints: number; completedPoints: number; blocked: number; carriedOver: number; showStoppers: number } | null;
  releases: Array<{ name: string; totalTickets: number; completedTickets: number }>;
}

const PAGE = 'Dashboard';

export const dashboardQuestions: ChatQuestionDef<DashboardChatData>[] = [
  {
    id: 'dash-active-count',
    pageName: PAGE,
    label: 'How many tickets are active right now?',
    description: 'Total active items broken down by status',
    category: 'Performance',
    icon: 'task_alt',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const blocks: ResponseBlock[] = [
        { type: 'kpi', label: 'Active tickets', value: d.tickets.length, icon: 'task_alt' },
      ];
      const entries = Object.entries(d.byStatus).sort((a, b) => b[1] - a[1]);
      if (entries.length > 0) {
        blocks.push({ type: 'barChart', label: 'By status', data: entries.map(([name, value]) => ({ name, value })) });
      }
      return blocks;
    },
  },
  {
    id: 'dash-workload',
    pageName: PAGE,
    label: 'Who has the most active tickets?',
    description: 'Workload by assignee',
    category: 'Team Insights',
    icon: 'group',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const entries = Object.entries(d.byAssignee).sort((a, b) => b[1] - a[1]).slice(0, 10);
      if (entries.length === 0) return [{ type: 'text', text: 'No assignee data available for active tickets.' }];
      return [{ type: 'barChart', label: 'Active tickets by assignee', data: entries.map(([name, value]) => ({ name, value })) }];
    },
  },
  {
    id: 'dash-blocked',
    pageName: PAGE,
    label: "What's blocked or carried over right now?",
    description: 'Blocked and spillover tickets',
    category: 'Delivery Risks',
    icon: 'block',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const blocked = d.tickets.filter(t => t.isBlocked);
      const carried = d.tickets.filter(t => t.spillover);
      const blocks: ResponseBlock[] = [
        { type: 'kpiGroup', items: [
          { label: 'Blocked', value: blocked.length, icon: 'block', tone: blocked.length > 0 ? 'critical' : 'positive' },
          { label: 'Carried over', value: carried.length, icon: 'history', tone: carried.length > 0 ? 'warning' : 'positive' },
        ] },
      ];
      if (blocked.length > 0) {
        blocks.push({ type: 'table', columns: ['Ticket', 'Assignee', 'Status', 'Summary'], rows: blocked.map(t => [t.key, t.assignee, t.status, t.summary]) });
      } else {
        blocks.push({ type: 'insight', tone: 'positive', title: 'Nothing blocked', detail: 'No active tickets are currently flagged as blocked.' });
      }
      return blocks;
    },
  },
  {
    id: 'dash-sprint-progress',
    pageName: PAGE,
    label: "What's our sprint progress?",
    description: 'Committed vs completed points',
    category: 'Release Readiness',
    icon: 'sprint',
    mode: 'deterministic',
    buildBlocks: (d) => {
      if (!d.sprintHealth) return [{ type: 'text', text: 'No active sprint data available (this project may be Kanban-based).' }];
      const { committedPoints, completedPoints, blocked, carriedOver, showStoppers } = d.sprintHealth;
      const pct = committedPoints > 0 ? Math.round((completedPoints / committedPoints) * 100) : 0;
      return [
        { type: 'progress', label: d.activeSprintName || 'Active sprint', percent: pct, sub: `${completedPoints} / ${committedPoints} points complete`, tone: pct >= 70 ? 'positive' : pct >= 40 ? 'warning' : 'critical' },
        { type: 'kpiGroup', items: [
          { label: 'Blocked', value: blocked, icon: 'block', tone: blocked > 0 ? 'critical' : 'positive' },
          { label: 'Carried over', value: carriedOver, icon: 'history', tone: carriedOver > 0 ? 'warning' : 'positive' },
          { label: 'Show stoppers', value: showStoppers, icon: 'warning', tone: showStoppers > 0 ? 'critical' : 'positive' },
        ] },
      ];
    },
  },
  {
    id: 'dash-done-period',
    pageName: PAGE,
    label: 'What did we complete this period?',
    description: 'Done tickets by assignee',
    category: 'Productivity',
    icon: 'check_circle',
    mode: 'deterministic',
    buildBlocks: (d) => {
      if (!d.doneThisPeriod || d.doneThisPeriod.total === 0) return [{ type: 'text', text: 'No tickets completed in the current period window.' }];
      const { total, from, to, assignees } = d.doneThisPeriod;
      return [
        { type: 'kpi', label: `Done (${from} to ${to})`, value: total, icon: 'check_circle', tone: 'positive' },
        { type: 'barChart', label: 'By assignee', data: assignees.map(a => ({ name: a.displayName, value: a.count })) },
      ];
    },
  },
  {
    id: 'dash-highest-cycle',
    pageName: PAGE,
    label: 'Which tickets have the highest cycle time?',
    description: 'Top 5 longest-running active tickets',
    category: 'Quality',
    icon: 'timer',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const sorted = [...d.tickets].filter(t => t.cycleTimeDays !== null).sort((a, b) => (b.cycleTimeDays ?? 0) - (a.cycleTimeDays ?? 0)).slice(0, 5);
      if (sorted.length === 0) return [{ type: 'text', text: 'No cycle time data available for active tickets.' }];
      return [{ type: 'table', columns: ['Ticket', 'Assignee', 'Status', 'Cycle time'], rows: sorted.map(t => [t.key, t.assignee, t.status, `${t.cycleTimeDays}d`]) }];
    },
  },
  {
    id: 'dash-hours-logged',
    pageName: PAGE,
    label: 'How many hours have we logged on active tickets?',
    description: 'Total and top contributors by hours',
    category: 'Productivity',
    icon: 'schedule',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const top = [...d.tickets].sort((a, b) => b.loggedHours - a.loggedHours).slice(0, 5);
      return [
        { type: 'kpi', label: 'Total hours logged', value: `${d.totalLoggedHours}h`, icon: 'schedule' },
        { type: 'table', columns: ['Ticket', 'Assignee', 'Hours'], rows: top.map(t => [t.key, t.assignee, `${t.loggedHours}h`]) },
      ];
    },
  },
  {
    id: 'dash-delivery-risk',
    pageName: PAGE,
    label: 'Summarize our delivery risk right now',
    description: 'AI analysis of blockers, stoppers, and overdue items',
    category: 'Delivery Risks',
    icon: 'warning',
    mode: 'ai',
    buildAiContext: (d) => {
      const blocked = d.tickets.filter(t => t.isBlocked);
      const slow = [...d.tickets].filter(t => t.cycleTimeDays !== null).sort((a, b) => (b.cycleTimeDays ?? 0) - (a.cycleTimeDays ?? 0)).slice(0, 5);
      const groundingBlocks: ResponseBlock[] = [
        { type: 'kpiGroup', items: [
          { label: 'Blocked', value: blocked.length, icon: 'block', tone: blocked.length > 0 ? 'critical' : 'positive' },
          { label: 'Show stoppers', value: d.sprintHealth?.showStoppers ?? 0, icon: 'warning', tone: (d.sprintHealth?.showStoppers ?? 0) > 0 ? 'critical' : 'positive' },
          { label: 'Carried over', value: d.sprintHealth?.carriedOver ?? 0, icon: 'history' },
        ] },
      ];
      const lines = [
        `Project: ${d.projectName}. Sprint: ${d.activeSprintName || 'N/A'}.`,
        `Blocked tickets (${blocked.length}): ${blocked.slice(0, 8).map(t => `${t.key} (${t.assignee})`).join(', ') || 'none'}`,
        `Top 5 longest cycle-time tickets: ${slow.map(t => `${t.key} ${t.cycleTimeDays}d (${t.status})`).join('; ') || 'none'}`,
        d.sprintHealth ? `Sprint points: ${d.sprintHealth.completedPoints}/${d.sprintHealth.committedPoints} complete, show stoppers: ${d.sprintHealth.showStoppers}.` : '',
      ].filter(Boolean);
      return { contextText: lines.join('\n'), groundingBlocks };
    },
  },
];
