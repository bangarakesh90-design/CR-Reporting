import type { ChatQuestionDef, ResponseBlock } from '../types';

export interface PrChatRow {
  prNumber: number;
  repo: string;
  title: string;
  author: string;
  state: 'open' | 'draft' | 'merged' | 'closed';
  cycleTimeDays: number | null;
  reviewTimeDays: number | null;
  approvals: number;
  stuck: boolean;
  unreviewed: boolean;
}

export interface PrDataChatData {
  projectName?: string;
  from: string;
  to: string;
  prs: PrChatRow[];
  repos: string[];
  people: string[];
}

const PAGE = 'PR Data';

export const prDataQuestions: ChatQuestionDef<PrDataChatData>[] = [
  {
    id: 'pr-merge-rate',
    pageName: PAGE,
    label: "What's our PR merge rate?",
    description: 'Merged vs total PRs in range',
    category: 'Performance',
    icon: 'query_stats',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const merged = d.prs.filter(p => p.state === 'merged').length;
      const total = d.prs.length;
      const rate = total > 0 ? Math.round((merged / total) * 100) : 0;
      return [
        { type: 'kpiGroup', items: [
          { label: 'Merged', value: merged, icon: 'check_circle', tone: 'positive' },
          { label: 'Total PRs', value: total, icon: 'description' },
          { label: 'Merge rate', value: `${rate}%`, icon: 'query_stats' },
        ] },
      ];
    },
  },
  {
    id: 'pr-stuck',
    pageName: PAGE,
    label: 'Which PRs are stuck?',
    description: 'No review or idle more than 3 days',
    category: 'Delivery Risks',
    icon: 'hourglass_bottom',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const stuck = d.prs.filter(p => p.stuck);
      if (stuck.length === 0) return [{ type: 'insight', tone: 'positive', title: 'No stuck PRs', detail: 'All open PRs have recent activity or review.' }];
      return [
        { type: 'kpi', label: 'Stuck PRs', value: stuck.length, icon: 'hourglass_bottom', tone: 'critical' },
        { type: 'table', columns: ['PR', 'Author', 'Repo', 'Title'], rows: stuck.map(p => [`#${p.prNumber}`, p.author, p.repo, p.title]) },
      ];
    },
  },
  {
    id: 'pr-unreviewed',
    pageName: PAGE,
    label: 'Which PRs were merged without review?',
    description: 'Unreviewed merges and review coverage',
    category: 'Quality',
    icon: 'rate_review',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const merged = d.prs.filter(p => p.state === 'merged');
      const unreviewed = merged.filter(p => p.unreviewed);
      const coverage = merged.length > 0 ? Math.round(((merged.length - unreviewed.length) / merged.length) * 100) : 0;
      const blocks: ResponseBlock[] = [
        { type: 'kpiGroup', items: [
          { label: 'Unreviewed merges', value: unreviewed.length, icon: 'rate_review', tone: unreviewed.length > 0 ? 'warning' : 'positive' },
          { label: 'Review coverage', value: `${coverage}%`, icon: 'verified', tone: coverage >= 80 ? 'positive' : 'warning' },
        ] },
      ];
      if (unreviewed.length > 0) {
        blocks.push({ type: 'table', columns: ['PR', 'Author', 'Repo', 'Title'], rows: unreviewed.map(p => [`#${p.prNumber}`, p.author, p.repo, p.title]) });
      }
      return blocks;
    },
  },
  {
    id: 'pr-fastest-author',
    pageName: PAGE,
    label: 'Who is fastest at merging PRs?',
    description: 'Author leaderboard by median cycle time',
    category: 'Team Insights',
    icon: 'leaderboard',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const byAuthor = new Map<string, number[]>();
      d.prs.filter(p => p.state === 'merged' && p.cycleTimeDays !== null).forEach(p => {
        const arr = byAuthor.get(p.author) || [];
        arr.push(p.cycleTimeDays as number);
        byAuthor.set(p.author, arr);
      });
      const rows = [...byAuthor.entries()].map(([author, days]) => {
        const sorted = [...days].sort((a, b) => a - b);
        const med = sorted[Math.ceil(sorted.length * 0.5) - 1];
        return { name: author, value: Math.round(med * 10) / 10 };
      }).sort((a, b) => a.value - b.value).slice(0, 10);
      if (rows.length === 0) return [{ type: 'text', text: 'No merged PRs with cycle-time data in this range.' }];
      return [{ type: 'barChart', label: 'Median cycle time (days, fastest first)', data: rows }];
    },
  },
  {
    id: 'pr-review-time',
    pageName: PAGE,
    label: "What's our median time to first review?",
    description: 'Review responsiveness across all PRs',
    category: 'Quality',
    icon: 'timer',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const times = d.prs.map(p => p.reviewTimeDays).filter((t): t is number => t !== null).sort((a, b) => a - b);
      if (times.length === 0) return [{ type: 'text', text: 'No review-time data available in this range.' }];
      const med = times[Math.ceil(times.length * 0.5) - 1];
      return [{ type: 'kpi', label: 'Median time to first review', value: `${Math.round(med * 10) / 10}d`, icon: 'timer' }];
    },
  },
  {
    id: 'pr-highest-cycle',
    pageName: PAGE,
    label: 'Which PR has the longest cycle time?',
    description: 'Top 5 slowest PRs',
    category: 'Quality',
    icon: 'speed',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const sorted = [...d.prs].filter(p => p.cycleTimeDays !== null).sort((a, b) => (b.cycleTimeDays ?? 0) - (a.cycleTimeDays ?? 0)).slice(0, 5);
      if (sorted.length === 0) return [{ type: 'text', text: 'No cycle-time data available in this range.' }];
      return [{ type: 'table', columns: ['PR', 'Author', 'Repo', 'Cycle time'], rows: sorted.map(p => [`#${p.prNumber}`, p.author, p.repo, `${p.cycleTimeDays}d`]) }];
    },
  },
  {
    id: 'pr-review-health',
    pageName: PAGE,
    label: 'Summarize our PR review health',
    description: 'AI analysis of stuck PRs, coverage, and backlog',
    category: 'Delivery Risks',
    icon: 'health_and_safety',
    mode: 'ai',
    buildAiContext: (d) => {
      const merged = d.prs.filter(p => p.state === 'merged');
      const stuck = d.prs.filter(p => p.stuck);
      const unreviewed = merged.filter(p => p.unreviewed);
      const open = d.prs.filter(p => p.state === 'open' || p.state === 'draft');
      const coverage = merged.length > 0 ? Math.round(((merged.length - unreviewed.length) / merged.length) * 100) : 0;
      const groundingBlocks: ResponseBlock[] = [
        { type: 'kpiGroup', items: [
          { label: 'Stuck PRs', value: stuck.length, icon: 'hourglass_bottom', tone: stuck.length > 0 ? 'critical' : 'positive' },
          { label: 'Review coverage', value: `${coverage}%`, icon: 'verified', tone: coverage >= 80 ? 'positive' : 'warning' },
          { label: 'Open backlog', value: open.length, icon: 'inbox' },
        ] },
      ];
      const lines = [
        `PR data from ${d.from} to ${d.to}. Repos: ${d.repos.join(', ') || 'N/A'}.`,
        `Total: ${d.prs.length}, merged: ${merged.length}, open/draft backlog: ${open.length}.`,
        `Stuck PRs (no review or idle >3d): ${stuck.length}${stuck.length > 0 ? ' — ' + stuck.slice(0, 8).map(p => `#${p.prNumber} (${p.author})`).join(', ') : ''}.`,
        `Unreviewed merges: ${unreviewed.length}. Review coverage: ${coverage}%.`,
      ];
      return { contextText: lines.join('\n'), groundingBlocks };
    },
  },
];
