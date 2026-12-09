import type { ChatQuestionDef, ResponseBlock } from '../types';

export interface UserMgmtChatData {
  users: Array<{ name: string; email: string; role: string; isActive: number; projects: string }>;
  projects: Array<{ name: string }>;
}

const PAGE = 'User Management';

export const userMgmtQuestions: ChatQuestionDef<UserMgmtChatData>[] = [
  {
    id: 'um-active-count',
    pageName: PAGE,
    label: 'How many active users do we have?',
    description: 'Active vs inactive user counts',
    category: 'Team Insights',
    icon: 'group',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const active = d.users.filter(u => u.isActive).length;
      return [
        { type: 'kpiGroup', items: [
          { label: 'Active', value: active, icon: 'check_circle', tone: 'positive' },
          { label: 'Inactive', value: d.users.length - active, icon: 'person_off', tone: 'neutral' },
          { label: 'Total', value: d.users.length, icon: 'group' },
        ] },
      ];
    },
  },
  {
    id: 'um-by-role',
    pageName: PAGE,
    label: 'Break down users by role',
    description: 'User counts per role',
    category: 'Team Insights',
    icon: 'bar_chart',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const byRole: Record<string, number> = {};
      d.users.forEach(u => { byRole[u.role] = (byRole[u.role] || 0) + 1; });
      return [{ type: 'barChart', label: 'Users by role', data: Object.entries(byRole).map(([name, value]) => ({ name, value })) }];
    },
  },
  {
    id: 'um-admins',
    pageName: PAGE,
    label: 'Who are the admins?',
    description: 'List superusers and admins',
    category: 'Team Insights',
    icon: 'shield_person',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const admins = d.users.filter(u => u.role === 'superuser' || u.role === 'admin');
      if (admins.length === 0) return [{ type: 'text', text: 'No admin or superuser accounts found.' }];
      return [{ type: 'table', columns: ['Name', 'Email', 'Role', 'Status'], rows: admins.map(u => [u.name, u.email, u.role, u.isActive ? 'Active' : 'Inactive']) }];
    },
  },
  {
    id: 'um-inactive',
    pageName: PAGE,
    label: 'List inactive users',
    description: 'Users currently deactivated',
    category: 'Team Insights',
    icon: 'person_off',
    mode: 'deterministic',
    buildBlocks: (d) => {
      const inactive = d.users.filter(u => !u.isActive);
      if (inactive.length === 0) return [{ type: 'insight', tone: 'positive', title: 'No inactive users', detail: 'All user accounts are currently active.' }];
      return [{ type: 'table', columns: ['Name', 'Email', 'Role'], rows: inactive.map(u => [u.name, u.email, u.role]) }];
    },
  },
  {
    id: 'um-project-count',
    pageName: PAGE,
    label: 'How many projects exist?',
    description: 'Total configured projects',
    category: 'Performance',
    icon: 'folder_open',
    mode: 'deterministic',
    buildBlocks: (d) => [{ type: 'kpi', label: 'Projects', value: d.projects.length, icon: 'folder_open' }] as ResponseBlock[],
  },
];
