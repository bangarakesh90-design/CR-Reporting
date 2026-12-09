import axios from 'axios';
import { computeCycleWindow } from './cycleWindow';
import { jqlProjectClause } from './validate';
import { fetchReleaseDataSafely, ReleaseBurndown } from './releaseBurndown';

function cycleDates(issue: Record<string, unknown>) {
  const changelog = issue.changelog as { histories?: Array<Record<string, unknown>> } | undefined;
  const { start, end } = computeCycleWindow(changelog?.histories);
  return { cycleStartDate: start, acceptanceTestingDate: end };
}

export interface JiraEpic {
  id: string;
  key: string;
  summary: string;
  status: string;
  totalStories: number;
  completedStories: number;
  storyPoints: number;
  completedPoints: number;
  dueDate: string | null;
}

export interface JiraWorkItem {
  id: string;
  key: string;
  summary: string;
  issueType: string;
  status: string;
  assignee: string;
  priority: string;
  storyPoints: number;
  epicKey: string | null;
  epicSummary: string | null;
  isBlocked: boolean;
  spillover: boolean;
  createdDate: string;
  resolutionDate: string | null;
  codeReviewEnteredDate: string | null;
  inProgressDate: string | null;
  cycleStartDate: string | null;
  acceptanceTestingDate: string | null;
  timeTracking: {
    originalEstimate: string | null;
    originalEstimateSeconds: number | null;
    remainingEstimate: string | null;
    remainingEstimateSeconds: number | null;
    timeSpent: string | null;
    timeSpentSeconds: number | null;
  } | null;
}

export interface JiraSprintMeta {
  sprintId: number;
  startDate: string | null;
  endDate: string | null;
  committedPoints: number;
  completedPoints: number;
}

export interface JiraReleaseTicket {
  id: string;
  key: string;
  summary: string;
  status: string;
}

export interface JiraDashboardData {
  epics: JiraEpic[];
  releaseTickets: JiraReleaseTicket[];
  releaseBurndowns: ReleaseBurndown[];
  releaseError: string | null;
  activeSprintName: string | null;
  nextSprintName: string | null;
  activeSprintItems: JiraWorkItem[];
  nextSprintItems: JiraWorkItem[];
  activeSprintMeta: JiraSprintMeta | null;
  kanbanItems?: JiraWorkItem[];
}

export interface JiraAssigneeOption {
  accountId: string;
  displayName: string;
  emailAddress: string;
}

export function buildJiraAuthHeader(token: string, email?: string): Record<string, string> {
  let authorization: string;
  if (email && email.trim()) {
    const encoded = Buffer.from(`${email.trim()}:${token}`).toString('base64');
    authorization = `Basic ${encoded}`;
  } else {
    authorization = `Bearer ${token}`;
  }
  return {
    Authorization: authorization,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

const projectClause = jqlProjectClause;

async function fetchAllSearchIssues(
  searchUrl: string,
  headers: Record<string, string>,
  jql: string,
  fields: string[],
  expand?: string
): Promise<Array<Record<string, unknown>>> {
  const issues: Array<Record<string, unknown>> = [];
  const PAGE = 100;
  let nextPageToken: string | undefined = undefined;

  while (true) {
    const body: Record<string, unknown> = {
      jql,
      fields,
      maxResults: PAGE,
    };
    if (expand) body.expand = expand;
    if (nextPageToken) body.nextPageToken = nextPageToken;

    const page = await axios.post(searchUrl, body, { headers, timeout: 20000 });
    const pageIssues = (page.data?.issues || []) as Array<Record<string, unknown>>;
    issues.push(...pageIssues);
    nextPageToken = page.data?.nextPageToken as string | undefined;
    if (!nextPageToken || pageIssues.length < PAGE) break;
  }

  return issues;
}

export async function resolveJiraAssignees(
  baseUrl: string,
  token: string,
  email: string | undefined,
  accountIds: string[]
): Promise<JiraAssigneeOption[]> {
  const ids = Array.from(new Set(accountIds.map(id => id.trim()).filter(Boolean)));
  if (ids.length === 0) return [];

  const base = baseUrl.replace(/\/$/, '');
  const headers = buildJiraAuthHeader(token, email);
  const resolved = new Map<string, JiraAssigneeOption>();

  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    // The bulk endpoint returns only 10 users per page by default, so ask for the maximum and follow the pages.
    for (let startAt = 0; ;) {
      const params = new URLSearchParams();
      for (const id of chunk) params.append('accountId', id);
      params.append('maxResults', '100');
      params.append('startAt', String(startAt));

      const resp = await axios.get(base + '/rest/api/3/user/bulk?' + params.toString(), {
        headers,
        timeout: 15000,
      });

      const users = (resp.data?.values || []) as Array<Record<string, unknown>>;
      for (const user of users) {
        const accountId = user.accountId as string | undefined;
        if (!accountId) continue;
        resolved.set(accountId, {
          accountId,
          displayName: (user.displayName as string) || accountId,
          emailAddress: (user.emailAddress as string | undefined) || '',
        });
      }
      if (resp.data?.isLast !== false || users.length === 0) break;
      startAt += users.length;
    }
  }

  // Anything the bulk lookup still missed (e.g. hidden profiles) gets a direct lookup before falling back to the raw ID.
  for (const accountId of ids.filter(id => !resolved.has(id))) {
    try {
      const resp = await axios.get(base + '/rest/api/3/user', { headers, timeout: 15000, params: { accountId } });
      const displayName = resp.data?.displayName as string | undefined;
      if (displayName) resolved.set(accountId, { accountId, displayName, emailAddress: (resp.data?.emailAddress as string | undefined) || '' });
    } catch {
      // Leave unresolved; the caller falls back to the account ID.
    }
  }

  return ids
    .map(accountId => resolved.get(accountId) || {
      accountId,
      displayName: accountId,
      emailAddress: '',
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function fetchJiraDashboard(
  baseUrl: string,
  projectKey: string,
  token: string,
  email?: string
): Promise<JiraDashboardData> {
  const base = baseUrl.replace(/\/$/, '');
  const headers = buildJiraAuthHeader(token, email);

  const FIELDS = [
    'summary', 'status', 'assignee', 'priority', 'issuetype',
    'customfield_10016', 'customfield_10028', 'customfield_10026',
    'customfield_10014', 'customfield_10020', 'parent', 'labels',
    'created', 'resolutiondate', 'timetracking'
  ];

  const searchUrl = `${base}/rest/api/3/search/jql`;
  const EPIC_FIELDS = ['summary', 'status', 'duedate', 'customfield_10016', 'customfield_10028', 'customfield_10026'];
  const STAT_FIELDS = ['summary', 'status', 'issuetype', 'customfield_10014', 'customfield_10016', 'customfield_10028', 'customfield_10026', 'parent'];

  const [epicResp, activeResp, nextResp, releaseData] = await Promise.all([
    axios.post(searchUrl, {
      jql: `${projectClause(projectKey)} AND issuetype = Epic ORDER BY created DESC`,
      fields: EPIC_FIELDS,
      maxResults: 200,
    }, { headers, timeout: 15000 }),
    axios.post(searchUrl, {
      jql: `${projectClause(projectKey)} AND sprint in openSprints() AND issuetype != Epic ORDER BY updated DESC`,
      fields: FIELDS,
      expand: 'changelog',
      maxResults: 200,
    }, { headers, timeout: 15000 }),
    axios.post(searchUrl, {
      jql: `${projectClause(projectKey)} AND sprint in futureSprints() AND issuetype != Epic ORDER BY rank ASC`,
      fields: FIELDS,
      expand: 'changelog',
      maxResults: 200,
    }, { headers, timeout: 15000 }),
    fetchReleaseDataSafely(base, projectKey, headers),
  ]);

  const allIssues: Array<Record<string, unknown>> = [];
  {
    const PAGE = 100;
    let nextPageToken: string | undefined = undefined;
    while (true) {
      const body: Record<string, unknown> = {
        jql: `project = "${projectKey}" AND issuetype not in (Epic, "Sub-task") ORDER BY created DESC`,
        fields: STAT_FIELDS,
        maxResults: PAGE,
      };
      if (nextPageToken) body.nextPageToken = nextPageToken;
      const page = await axios.post(searchUrl, body, { headers, timeout: 20000 });
      const pageIssues = (page.data?.issues || []) as Array<Record<string, unknown>>;
      allIssues.push(...pageIssues);
      nextPageToken = page.data?.nextPageToken as string | undefined;
      if (!nextPageToken || pageIssues.length < PAGE) break;
    }
  }

  const epicIssues = (epicResp.data?.issues || []) as Array<Record<string, unknown>>;
  const activeIssues = (activeResp.data?.issues || []) as Array<Record<string, unknown>>;
  const nextIssues = (nextResp.data?.issues || []) as Array<Record<string, unknown>>;

  const epicMap = new Map<string, JiraEpic>();
  for (const issue of epicIssues) {
    const f = issue.fields as Record<string, unknown>;
    epicMap.set(issue.key as string, {
      id: issue.id as string,
      key: issue.key as string,
      summary: (f.summary as string) || (issue.key as string),
      status: ((f.status as Record<string, unknown>)?.name as string) || '',
      totalStories: 0,
      completedStories: 0,
      storyPoints: 0,
      completedPoints: 0,
      dueDate: (f.duedate as string) || null,
    });
  }

  function extractSprintName(issues: Array<Record<string, unknown>>, state: 'active' | 'future'): string | null {
    for (const issue of issues) {
      const f = issue.fields as Record<string, unknown>;
      const sprints = f?.customfield_10020;
      if (Array.isArray(sprints)) {
        const match = (sprints as Array<Record<string, unknown>>).find(s => s.state === state);
        if (match?.name) return match.name as string;
      }
    }
    return null;
  }

  function mapIssue(issue: Record<string, unknown>): JiraWorkItem {
    const f = issue.fields as Record<string, unknown>;
    const status = ((f.status as Record<string, unknown>)?.name as string) || 'Unknown';
    const assigneeObj = f.assignee as Record<string, unknown> | null;
    const points = (f.customfield_10016 as number | null) ?? (f.customfield_10028 as number | null) ?? (f.customfield_10026 as number | null) ?? 0;
    const timetracking = f.timetracking as Record<string, unknown> | null;

    const classicEpicLink = f.customfield_10014 as string | null;
    let epicKey: string | null = null;
    let epicSummary: string | null = null;
    if (classicEpicLink) {
      epicKey = classicEpicLink;
    } else {
      const parent = f.parent as Record<string, unknown> | null;
      if (parent) {
        const parentType = ((parent.fields as Record<string, unknown>)?.issuetype as Record<string, unknown>)?.name as string;
        if (parentType === 'Epic') {
          epicKey = parent.key as string;
          epicSummary = ((parent.fields as Record<string, unknown>)?.summary as string) || (parent.key as string);
          if (!epicMap.has(epicKey)) {
            const parentFields = parent.fields as Record<string, unknown>;
            epicMap.set(epicKey, {
              id: (parent.id as string) || epicKey,
              key: epicKey,
              summary: epicSummary,
              status: '',
              totalStories: 0,
              completedStories: 0,
              storyPoints: 0,
              completedPoints: 0,
              dueDate: (parentFields?.duedate as string) || null,
            });
          }
        }
      }
    }

    const labels: string[] = (f.labels as string[]) || [];
    const isBlocked = labels.some(l => l.toLowerCase().includes('blocked'));
    const sprintHistory = f.customfield_10020;
    const spillover = Array.isArray(sprintHistory)
      ? (sprintHistory as Array<Record<string, unknown>>).some(s => s.state === 'closed')
      : false;

    let codeReviewEnteredDate: string | null = null;
    const CODE_REVIEW_STATUSES = ['code review', 'in review'];
    let inProgressDate: string | null = null;
    const IN_PROGRESS_STATUSES = ['in progress', 'in-progress'];

    if (CODE_REVIEW_STATUSES.includes(status.toLowerCase())) {
      const changelog = issue.changelog as { histories?: Array<Record<string, unknown>> } | undefined;
      if (changelog?.histories) {
        const sorted = [...changelog.histories].sort((a, b) => new Date(b.created as string).getTime() - new Date(a.created as string).getTime());
        for (const history of sorted) {
          const histItems = history.items as Array<Record<string, unknown>>;
          const hit = histItems?.find(item => item.field === 'status' && CODE_REVIEW_STATUSES.includes(((item['toString'] as string) || '').toLowerCase()));
          if (hit) {
            codeReviewEnteredDate = history.created as string;
            break;
          }
        }
      }
    }

    {
      const changelog = issue.changelog as { histories?: Array<Record<string, unknown>> } | undefined;
      if (changelog?.histories) {
        const sorted = [...changelog.histories].sort((a, b) => new Date(b.created as string).getTime() - new Date(a.created as string).getTime());
        for (const history of sorted) {
          const histItems = history.items as Array<Record<string, unknown>>;
          const hit = histItems?.find(item => item.field === 'status' && IN_PROGRESS_STATUSES.includes(((item['toString'] as string) || '').toLowerCase()));
          if (hit) {
            inProgressDate = history.created as string;
            break;
          }
        }
      }
    }

    return {
      id: issue.id as string,
      key: issue.key as string,
      summary: (f.summary as string) || '',
      issueType: ((f.issuetype as Record<string, unknown>)?.name as string) || '',
      status,
      assignee: (assigneeObj?.displayName as string) || 'Unassigned',
      priority: ((f.priority as Record<string, unknown>)?.name as string) || 'Medium',
      storyPoints: points,
      epicKey,
      epicSummary,
      isBlocked,
      spillover,
      createdDate: (f.created as string) || '',
      resolutionDate: (f.resolutiondate as string) || null,
      codeReviewEnteredDate,
      inProgressDate,
      ...cycleDates(issue),
      timeTracking: timetracking ? {
        originalEstimate: (timetracking.originalEstimate as string | undefined) || null,
        originalEstimateSeconds: typeof timetracking.originalEstimateSeconds === 'number' ? timetracking.originalEstimateSeconds as number : null,
        remainingEstimate: (timetracking.remainingEstimate as string | undefined) || null,
        remainingEstimateSeconds: typeof timetracking.remainingEstimateSeconds === 'number' ? timetracking.remainingEstimateSeconds as number : null,
        timeSpent: (timetracking.timeSpent as string | undefined) || null,
        timeSpentSeconds: typeof timetracking.timeSpentSeconds === 'number' ? timetracking.timeSpentSeconds as number : null,
      } : null,
    };
  }

  const DONE_STATUSES = ['done', 'closed', 'resolved', 'complete', 'completed'];
  for (const issue of allIssues) {
    const f = issue.fields as Record<string, unknown>;
    const status = ((f.status as Record<string, unknown>)?.name as string) || '';
    const points = (f.customfield_10016 as number | null) ?? (f.customfield_10028 as number | null) ?? (f.customfield_10026 as number | null) ?? 0;
    const isDone = DONE_STATUSES.includes(status.toLowerCase());

    let epicKey: string | null = null;
    const classicLink = f.customfield_10014 as string | null;
    if (classicLink) {
      epicKey = classicLink;
    } else {
      const parent = f.parent as Record<string, unknown> | null;
      if (parent) {
        const parentType = ((parent.fields as Record<string, unknown>)?.issuetype as Record<string, unknown>)?.name as string;
        if (parentType === 'Epic') {
          epicKey = parent.key as string;
          if (!epicMap.has(epicKey)) {
            const parentFields = parent.fields as Record<string, unknown>;
            epicMap.set(epicKey, {
              id: (parent.id as string) || epicKey,
              key: epicKey,
              summary: (parentFields?.summary as string) || epicKey,
              status: ((parentFields?.status as Record<string, unknown>)?.name as string) || '',
              totalStories: 0,
              completedStories: 0,
              storyPoints: 0,
              completedPoints: 0,
              dueDate: (parentFields?.duedate as string) || null,
            });
          }
        }
      }
    }

    if (epicKey && epicMap.has(epicKey)) {
      const epic = epicMap.get(epicKey)!;
      epic.totalStories++;
      epic.storyPoints += points;
      if (isDone) {
        epic.completedStories++;
        epic.completedPoints += points;
      }
    }
  }

  const activeIssuePool = activeIssues.length > 0 ? activeIssues : allIssues;
  const activeSprintItems = activeIssuePool.map(mapIssue);

  let nearestFutureSprint: Record<string, unknown> | null = null;
  for (const issue of nextIssues) {
    const f = issue.fields as Record<string, unknown>;
    const sprints = f?.customfield_10020;
    if (Array.isArray(sprints)) {
      for (const s of sprints as Array<Record<string, unknown>>) {
        if (s.state === 'future') {
          if (!nearestFutureSprint || (s.id as number) < (nearestFutureSprint.id as number)) {
            nearestFutureSprint = s;
          }
        }
      }
    }
  }

  const filteredNextIssues = nearestFutureSprint
    ? nextIssues.filter(issue => {
        const f = issue.fields as Record<string, unknown>;
        const sprints = f?.customfield_10020;
        if (Array.isArray(sprints)) {
          return (sprints as Array<Record<string, unknown>>).some(s => s.state === 'future' && s.id === nearestFutureSprint!.id);
        }
        return false;
      })
    : nextIssues;

  const nextSprintItems = filteredNextIssues.map(mapIssue);
  const nextSprintName = nearestFutureSprint ? (nearestFutureSprint.name as string) : null;
  const epics = Array.from(epicMap.values());

  const DONE_STATUSES_META = ['done', 'closed', 'resolved', 'complete', 'completed'];
  let activeSprintMeta: JiraSprintMeta | null = null;
  for (const issue of activeIssuePool) {
    const f = issue.fields as Record<string, unknown>;
    const sprints = f?.customfield_10020;
    if (Array.isArray(sprints)) {
      const activeSprint = (sprints as Array<Record<string, unknown>>).find(s => s.state === 'active');
      if (activeSprint) {
        const committedPoints = activeSprintItems.reduce((sum, i) => sum + (i.storyPoints || 0), 0);
        const completedPoints = activeSprintItems
          .filter(i => DONE_STATUSES_META.includes(i.status.toLowerCase()))
          .reduce((sum, i) => sum + (i.storyPoints || 0), 0);
        activeSprintMeta = {
          sprintId: activeSprint.id as number,
          startDate: (activeSprint.startDate as string) || null,
          endDate: (activeSprint.endDate as string) || null,
          committedPoints,
          completedPoints,
        };
        break;
      }
    }
  }

  if (!activeSprintMeta && activeSprintItems.length > 0) {
    const committedPoints = activeSprintItems.reduce((sum, i) => sum + (i.storyPoints || 0), 0);
    const completedPoints = activeSprintItems
      .filter(i => DONE_STATUSES_META.includes(i.status.toLowerCase()))
      .reduce((sum, i) => sum + (i.storyPoints || 0), 0);
    activeSprintMeta = {
      sprintId: 0,
      startDate: null,
      endDate: null,
      committedPoints,
      completedPoints,
    };
  }

  return {
    epics,
    ...releaseData,
    activeSprintName: extractSprintName(activeIssuePool, 'active'),
    nextSprintName,
    activeSprintItems,
    nextSprintItems,
    activeSprintMeta,
  };
}

export async function fetchKanbanDashboard(
  baseUrl: string,
  projectKey: string,
  token: string,
  email: string | undefined,
  assigneeIds: string[]
): Promise<JiraDashboardData> {
  const base = baseUrl.replace(/\/$/, '');
  const headers = buildJiraAuthHeader(token, email);

  const FIELDS = [
    'summary', 'status', 'assignee', 'priority', 'issuetype',
    'customfield_10016', 'customfield_10028', 'customfield_10026',
    'customfield_10014', 'parent', 'labels', 'created', 'resolutiondate', 'timetracking'
  ];
  const EPIC_FIELDS = ['summary', 'status', 'duedate', 'customfield_10016', 'customfield_10028', 'customfield_10026'];
  const STAT_FIELDS = ['summary', 'status', 'issuetype', 'customfield_10014', 'customfield_10016', 'customfield_10028', 'customfield_10026', 'parent'];

  const DONE_STATUSES = ['done', 'closed', 'resolved', 'complete', 'completed'];
  const assigneeClause = assigneeIds.length > 0
    ? ` AND assignee in (${assigneeIds.map(id => `"${id}"`).join(',')})`
    : '';

  const searchUrl = `${base}/rest/api/3/search/jql`;
  const kanbanJql = `${projectClause(projectKey)} AND issuetype != Epic${assigneeClause} ORDER BY updated DESC`;

  const [epicResp, kanbanIssues, releaseData] = await Promise.all([
    axios.post(searchUrl, {
      jql: `${projectClause(projectKey)} AND issuetype = Epic ORDER BY created DESC`,
      fields: EPIC_FIELDS,
      maxResults: 200,
    }, { headers, timeout: 15000 }),
    fetchAllSearchIssues(searchUrl, headers, kanbanJql, FIELDS, 'changelog'),
    fetchReleaseDataSafely(base, projectKey, headers),
  ]);

  const epicIssues = (epicResp.data?.issues || []) as Array<Record<string, unknown>>;
  const epicMap = new Map<string, JiraEpic>();
  for (const issue of epicIssues) {
    const f = issue.fields as Record<string, unknown>;
    epicMap.set(issue.key as string, {
      id: issue.id as string,
      key: issue.key as string,
      summary: (f.summary as string) || (issue.key as string),
      status: ((f.status as Record<string, unknown>)?.name as string) || '',
      totalStories: 0,
      completedStories: 0,
      storyPoints: 0,
      completedPoints: 0,
      dueDate: (f.duedate as string) || null,
    });
  }

  function mapKanbanIssue(issue: Record<string, unknown>): JiraWorkItem {
    const f = issue.fields as Record<string, unknown>;
    const status = ((f.status as Record<string, unknown>)?.name as string) || 'Unknown';
    const assigneeObj = f.assignee as Record<string, unknown> | null;
    const points = (f.customfield_10016 as number | null) ?? (f.customfield_10028 as number | null) ?? (f.customfield_10026 as number | null) ?? 0;
    const timetracking = f.timetracking as Record<string, unknown> | null;
    const classicEpicLink = f.customfield_10014 as string | null;

    let epicKey: string | null = null;
    let epicSummary: string | null = null;
    if (classicEpicLink) {
      epicKey = classicEpicLink;
    } else {
      const parent = f.parent as Record<string, unknown> | null;
      if (parent) {
        const parentType = ((parent.fields as Record<string, unknown>)?.issuetype as Record<string, unknown>)?.name as string;
        if (parentType === 'Epic') {
          epicKey = parent.key as string;
          epicSummary = ((parent.fields as Record<string, unknown>)?.summary as string) || (parent.key as string);
          if (!epicMap.has(epicKey)) {
            const parentFields = parent.fields as Record<string, unknown>;
            epicMap.set(epicKey, {
              id: (parent.id as string) || epicKey,
              key: epicKey,
              summary: epicSummary,
              status: '',
              totalStories: 0,
              completedStories: 0,
              storyPoints: 0,
              completedPoints: 0,
              dueDate: (parentFields?.duedate as string) || null,
            });
          }
        }
      }
    }

    const labels: string[] = (f.labels as string[]) || [];
    const isBlocked = labels.some(l => l.toLowerCase().includes('blocked'));
    let inProgressDate: string | null = null;
    const IN_PROGRESS_STATUSES = ['in progress', 'in-progress'];
    {
      const changelog = issue.changelog as { histories?: Array<Record<string, unknown>> } | undefined;
      if (changelog?.histories) {
        const sorted = [...changelog.histories].sort((a, b) => new Date(b.created as string).getTime() - new Date(a.created as string).getTime());
        for (const history of sorted) {
          const histItems = history.items as Array<Record<string, unknown>>;
          const hit = histItems?.find(item => item.field === 'status' && IN_PROGRESS_STATUSES.includes(((item['toString'] as string) || '').toLowerCase()));
          if (hit) {
            inProgressDate = history.created as string;
            break;
          }
        }
      }
    }

    return {
      id: issue.id as string,
      key: issue.key as string,
      summary: (f.summary as string) || '',
      issueType: ((f.issuetype as Record<string, unknown>)?.name as string) || '',
      status,
      assignee: (assigneeObj?.displayName as string) || 'Unassigned',
      priority: ((f.priority as Record<string, unknown>)?.name as string) || 'Medium',
      storyPoints: points,
      epicKey,
      epicSummary,
      isBlocked,
      spillover: false,
      createdDate: (f.created as string) || '',
      resolutionDate: (f.resolutiondate as string) || null,
      codeReviewEnteredDate: null,
      inProgressDate,
      ...cycleDates(issue),
      timeTracking: timetracking ? {
        originalEstimate: (timetracking.originalEstimate as string | undefined) || null,
        originalEstimateSeconds: typeof timetracking.originalEstimateSeconds === 'number' ? timetracking.originalEstimateSeconds as number : null,
        remainingEstimate: (timetracking.remainingEstimate as string | undefined) || null,
        remainingEstimateSeconds: typeof timetracking.remainingEstimateSeconds === 'number' ? timetracking.remainingEstimateSeconds as number : null,
        timeSpent: (timetracking.timeSpent as string | undefined) || null,
        timeSpentSeconds: typeof timetracking.timeSpentSeconds === 'number' ? timetracking.timeSpentSeconds as number : null,
      } : null,
    };
  }

  const kanbanItems = kanbanIssues.map(mapKanbanIssue);

  const allIssues: Array<Record<string, unknown>> = [];
  {
    const PAGE = 100;
    let nextPageToken: string | undefined = undefined;
    while (true) {
      const body: Record<string, unknown> = {
        jql: `project = "${projectKey}" AND issuetype not in (Epic, "Sub-task") ORDER BY created DESC`,
        fields: STAT_FIELDS,
        maxResults: PAGE,
      };
      if (nextPageToken) body.nextPageToken = nextPageToken;
      const page = await axios.post(searchUrl, body, { headers, timeout: 20000 });
      const pageIssues = (page.data?.issues || []) as Array<Record<string, unknown>>;
      allIssues.push(...pageIssues);
      nextPageToken = page.data?.nextPageToken as string | undefined;
      if (!nextPageToken || pageIssues.length < PAGE) break;
    }
  }

  for (const issue of allIssues) {
    const f = issue.fields as Record<string, unknown>;
    const status = ((f.status as Record<string, unknown>)?.name as string) || '';
    const points = (f.customfield_10016 as number | null) ?? (f.customfield_10028 as number | null) ?? (f.customfield_10026 as number | null) ?? 0;
    const isDone = DONE_STATUSES.includes(status.toLowerCase());
    let epicKey: string | null = null;
    const classicLink = f.customfield_10014 as string | null;
    if (classicLink) {
      epicKey = classicLink;
    } else {
      const parent = f.parent as Record<string, unknown> | null;
      if (parent && ((parent.fields as Record<string, unknown>)?.issuetype as Record<string, unknown>)?.name === 'Epic') {
        epicKey = parent.key as string;
        if (!epicMap.has(epicKey)) {
          const pf = parent.fields as Record<string, unknown>;
          epicMap.set(epicKey, {
            id: (parent.id as string) || epicKey,
            key: epicKey,
            summary: (pf?.summary as string) || epicKey,
            status: ((pf?.status as Record<string, unknown>)?.name as string) || '',
            totalStories: 0,
            completedStories: 0,
            storyPoints: 0,
            completedPoints: 0,
            dueDate: (pf?.duedate as string) || null,
          });
        }
      }
    }

    if (epicKey && epicMap.has(epicKey)) {
      const epic = epicMap.get(epicKey)!;
      epic.totalStories++;
      epic.storyPoints += points;
      if (isDone) {
        epic.completedStories++;
        epic.completedPoints += points;
      }
    }
  }


  return {
    epics: Array.from(epicMap.values()),
    ...releaseData,
    activeSprintName: null,
    nextSprintName: null,
    activeSprintItems: [],
    nextSprintItems: [],
    activeSprintMeta: null,
    kanbanItems,
  };
}


