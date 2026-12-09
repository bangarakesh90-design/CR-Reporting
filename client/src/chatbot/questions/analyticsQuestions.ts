import type { ChatQuestionDef, ResponseBlock } from '../types';

export interface AnalyticsChatData {
  projectName: string;
  periodLabel: string;
  performers: Array<{ assignee: string; ticketsDelivered: number; avgCycleTimeDays: number | null }>;
  weeklyTime: Array<{ assignee: string; hours: number }>;
  teamProductivity: Array<{ name: string; role: string | null; totalPoints: number; storyCount: number; prsMerged: number; medianTicketCycleTime: number | null }>;
}

const PAGE = 'Analytics';

export const analyticsQuestions: ChatQuestionDef<AnalyticsChatData>[] = [
  {
    id: 'an-top-performer',
    pageName: PAGE,
    label: 'Who was the top performer this period?',
    description: 'Tickets delivered leaderboard',
    category: 'Performance',
    icon: 'emoji_events',
    mode: 'deterministic',
    buildBlocks: (d) => {
      if (d.performers.length === 0) return [{ type: 'text', text: 'No performer data for this period.' }];
      const top = d.performers[0];
      return [
        { type: 'kpi', label: `Top performer (${d.periodLabel})`, value: top.assignee, icon: 'emoji_events', sub: `${top.ticketsDelivered} tickets delivered` },
        { type: 'barChart', label: 'Tickets delivered', data: d.performers.slice(0, 10).map(p => ({ name: p.assignee, value: p.ticketsDelivered })) },
      ];
    },
  },
  {
    id: 'an-avg-cycle',
    pageName: PAGE,
    label: "What's the team's average cycle time?",
    description: 'Mean cycle time across all contributors',
    category: 'Quality',
    icon: 'timer',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const valid = d.performers.filter(p => p.avgCycleTimeDays !== null);
      if (valid.length === 0) return [{ type: 'text', text: 'No cycle-time data available for this period.' }];
      const avg = valid.reduce((s, p) => s + (p.avgCycleTimeDays ?? 0), 0) / valid.length;
      return [{ type: 'kpi', label: 'Team avg cycle time', value: `${avg.toFixed(1)}d`, icon: 'timer' }];
    },
  },
  {
    id: 'an-hours-logged',
    pageName: PAGE,
    label: 'Who logged the most hours this period?',
    description: 'Weekly logged time by assignee',
    category: 'Productivity',
    icon: 'schedule',
    mode: 'deterministic',
    buildBlocks: (d) => {
      if (d.weeklyTime.length === 0) return [{ type: 'text', text: 'No logged-time data available for this period.' }];
      const total = d.weeklyTime.reduce((s, a) => s + a.hours, 0);
      const sorted = [...d.weeklyTime].sort((a, b) => b.hours - a.hours).slice(0, 10);
      return [
        { type: 'kpi', label: 'Total hours logged', value: `${total.toFixed(1)}h`, icon: 'schedule' },
        { type: 'barChart', label: 'Hours by assignee', data: sorted.map(a => ({ name: a.assignee, value: Math.round(a.hours * 10) / 10 })) },
      ];
    },
  },
  {
    id: 'an-team-productivity',
    pageName: PAGE,
    label: 'How does team productivity compare across members?',
    description: 'Points, stories, and PRs merged per person',
    category: 'Team Insights',
    icon: 'bar_chart',
    mode: 'deterministic',
    buildBlocks: (d) => {
      if (d.teamProductivity.length === 0) return [{ type: 'text', text: 'No team productivity data loaded. Open the Team Productivity report first.' }];
      return [{ type: 'table', columns: ['Name', 'Role', 'Points', 'Stories', 'PRs merged', 'Median cycle'], rows: d.teamProductivity.map(r => [r.name, r.role || '-', r.totalPoints, r.storyCount, r.prsMerged, r.medianTicketCycleTime ?? '-']) }];
    },
  },
  {
    id: 'an-summarize-performance',
    pageName: PAGE,
    label: 'Summarize team performance this period',
    description: 'AI interpretation of delivery and productivity',
    category: 'Performance',
    icon: 'summarize',
    mode: 'ai',
    buildAiContext: (d) => {
      const groundingBlocks: ResponseBlock[] = [];
      if (d.performers.length > 0) {
        groundingBlocks.push({ type: 'barChart', label: 'Tickets delivered', data: d.performers.slice(0, 8).map(p => ({ name: p.assignee, value: p.ticketsDelivered })) });
      }
      const lines = [
        `Project: ${d.projectName}. Period: ${d.periodLabel}.`,
        `Performers: ${d.performers.map(p => `${p.assignee} ${p.ticketsDelivered} tickets${p.avgCycleTimeDays !== null ? `, ${p.avgCycleTimeDays}d avg cycle` : ''}`).join('; ') || 'none'}`,
        d.teamProductivity.length > 0 ? `Team productivity: ${d.teamProductivity.map(r => `${r.name} ${r.totalPoints}pts/${r.prsMerged}PRs`).join('; ')}` : '',
      ].filter(Boolean);
      return { contextText: lines.join('\n'), groundingBlocks };
    },
  },
  {
    id: 'an-delivery-risk',
    pageName: PAGE,
    label: 'Identify potential delivery risks',
    description: 'AI flags slow cycle times or low throughput',
    category: 'Delivery Risks',
    icon: 'warning',
    mode: 'ai',
    buildAiContext: (d) => {
      const slow = d.performers.filter(p => p.avgCycleTimeDays !== null && (p.avgCycleTimeDays as number) > 7);
      const lines = [
        `Project: ${d.projectName}. Period: ${d.periodLabel}.`,
        `Contributors with avg cycle time over 7 days: ${slow.map(p => `${p.assignee} (${p.avgCycleTimeDays}d)`).join(', ') || 'none'}`,
        `Lowest throughput contributors: ${[...d.performers].sort((a, b) => a.ticketsDelivered - b.ticketsDelivered).slice(0, 3).map(p => `${p.assignee} (${p.ticketsDelivered})`).join(', ') || 'none'}`,
      ];
      return { contextText: lines.join('\n') };
    },
  },
];
