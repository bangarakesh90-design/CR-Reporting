import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { hasProjectAccess as checkProjectAccess } from '../middleware/projectAccess';
import { isIsoDate, jqlProjectClause } from '../services/validate';
import { decrypt } from '../services/crypto';
import { buildJiraAuthHeader, resolveJiraAssignees } from '../services/jira';
import { summarizePrReviews } from '../services/prReviewMetrics';
import { computeCycleWindow } from '../services/cycleWindow';
import { mapWithConcurrency } from '../services/concurrency';
import db from '../db/connection';
import axios from 'axios';

const router = Router();


type AnalyticsPeriod = 'monthly' | 'quarterly' | 'yearly' | 'ytd';

type ProjectRow = {
  id: number;
  name: string;
  jira_base_url: string;
  jira_project_key: string;
  jira_token: string;
  jira_email: string;
  jira_assignees: string;
  github_pat: string;
  github_repos: string;
  jira_github_mappings: string;
};

type JiraGithubMappingEntry = {
  githubLogin: string;
  role: string;
};

function parsePeriod(req: Request) {
  const now = new Date();
  const month = parseInt((req.query.month as string) || String(now.getMonth() + 1), 10);
  const year = parseInt((req.query.year as string) || String(now.getFullYear()), 10);
  const period = ((req.query.period as string) || 'monthly').toLowerCase() as AnalyticsPeriod;
  const projectIdParam = req.query.projectId ? Number(req.query.projectId) : null;

  if (month < 1 || month > 12 || year < 2000 || year > 2100) {
    throw new Error('Invalid month or year');
  }

  if (!['monthly', 'quarterly', 'yearly', 'ytd'].includes(period)) {
    throw new Error('Invalid period');
  }

  let from = `${year}-${String(month).padStart(2, '0')}-01`;
  let toMonth = month;
  let periodLabel = '';

  if (period === 'quarterly') {
    const quarter = Math.floor((month - 1) / 3) + 1;
    const quarterStartMonth = (quarter - 1) * 3 + 1;
    const quarterEndMonth = quarterStartMonth + 2;
    from = `${year}-${String(quarterStartMonth).padStart(2, '0')}-01`;
    toMonth = quarterEndMonth;
    periodLabel = `Q${quarter} ${year}`;
  } else if (period === 'yearly') {
    from = `${year}-01-01`;
    toMonth = 12;
    periodLabel = `${year}`;
  } else if (period === 'ytd') {
    from = `${year}-01-01`;
    toMonth = month;
    periodLabel = `Year to Date ${year}`;
  } else {
    periodLabel = new Date(year, month - 1, 1).toLocaleString('default', { month: 'long', year: 'numeric' });
  }

  const lastDay = new Date(year, toMonth, 0).getDate();
  const to = `${year}-${String(toMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  return { month, year, period, from, to, periodLabel, projectIdParam };
}

function getProjects(projectIdParam: number | null): ProjectRow[] {
  if (projectIdParam) {
    const project = db.prepare(
      'SELECT id, name, jira_base_url, jira_project_key, jira_token, jira_email, jira_assignees, github_pat, github_repos, jira_github_mappings FROM projects WHERE id = ? AND is_archived = 0'
    ).get(projectIdParam) as ProjectRow | undefined;
    if (!project) throw new Error('Project not found');
    return [project];
  }

  return db.prepare(
    'SELECT id, name, jira_base_url, jira_project_key, jira_token, jira_email, jira_assignees, github_pat, github_repos, jira_github_mappings FROM projects WHERE is_archived = 0'
  ).all() as ProjectRow[];
}

const buildProjectClause = jqlProjectClause;


function parseJiraGithubMappings(raw: string | undefined): Record<string, JiraGithubMappingEntry> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, JiraGithubMappingEntry> = {};
    for (const [accountId, value] of Object.entries(parsed)) {
      if (!accountId.trim()) continue;
      if (typeof value === 'string') {
        const githubLogin = value.trim();
        if (githubLogin) result[accountId.trim()] = { githubLogin, role: '' };
        continue;
      }
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const githubLogin = typeof (value as Record<string, unknown>).githubLogin === 'string'
        ? ((value as Record<string, unknown>).githubLogin as string).trim()
        : '';
      const role = typeof (value as Record<string, unknown>).role === 'string'
        ? ((value as Record<string, unknown>).role as string).trim()
        : '';
      if (githubLogin || role) result[accountId.trim()] = { githubLogin, role };
    }
    return result;
  } catch {
    return {};
  }
}

function buildGithubHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CR-Reporting',
  };
}


function parseDateRange(req: Request): { projectId: number; from: string; to: string } {
  const projectId = Number(req.query.projectId);
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  if (!projectId || Number.isNaN(projectId)) throw new Error('projectId is required');
  if (!isIsoDate(from) || !isIsoDate(to)) throw new Error('Valid from and to dates are required');
  if (from > to) throw new Error('from date must be before to date');
  return { projectId, from, to };
}

function endOfDayIso(date: string): string {
  return `${date}T23:59:59Z`;
}

function startOfDayIso(date: string): string {
  return `${date}T00:00:00Z`;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return round1(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return round1(sorted[middle]);
  return round1((sorted[middle - 1] + sorted[middle]) / 2);
}

function daysBetween(startIso: string, endIso: string): number | null {
  if (!startIso || !endIso) return null;
  const diffMs = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return null;
  return round1(diffMs / (1000 * 60 * 60 * 24));
}

async function fetchGithubPaged<T>(url: string, headers: Record<string, string>, params: Record<string, string | number | undefined>) {
  const items: T[] = [];
  let page = 1;
  const perPage = 100;
  while (true) {
    const response = await axios.get(url, {
      headers,
      timeout: 30000,
      params: { ...params, per_page: perPage, page },
    });
    const pageItems = (response.data || []) as T[];
    items.push(...pageItems);
    if (pageItems.length < perPage) break;
    page += 1;
  }
  return items;
}

async function fetchAllSearchIssues(
  searchUrl: string,
  headers: Record<string, string>,
  jql: string,
  fields: string[],
  expand?: string,
): Promise<Array<Record<string, unknown>>> {
  const issues: Array<Record<string, unknown>> = [];
  const pageSize = 100;
  let nextPageToken: string | undefined;

  while (true) {
    const body: Record<string, unknown> = { jql, fields, maxResults: pageSize };
    if (expand) body.expand = expand;
    if (nextPageToken) body.nextPageToken = nextPageToken;

    const response = await axios.post(searchUrl, body, { headers, timeout: 30000 });
    const pageIssues = (response.data?.issues || []) as Array<Record<string, unknown>>;
    issues.push(...pageIssues);
    nextPageToken = response.data?.nextPageToken as string | undefined;
    if (!nextPageToken || pageIssues.length < pageSize) break;
  }

  return issues;
}

function parseYmdAsUtc(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}

function toYmdUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getWeekStart(dateValue: string): string {
  const date = parseYmdAsUtc(dateValue);
  const day = date.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setUTCDate(date.getUTCDate() + diff);
  return toYmdUtc(date);
}

function getWeekEnd(weekStart: string): string {
  const date = parseYmdAsUtc(weekStart);
  date.setUTCDate(date.getUTCDate() + 6);
  return toYmdUtc(date);
}

function listWeeks(from: string, to: string) {
  const weeks: Array<{ weekStart: string; weekEnd: string; label: string }> = [];
  const cursor = parseYmdAsUtc(getWeekStart(from));
  const end = parseYmdAsUtc(to);

  while (cursor.getTime() <= end.getTime()) {
    const weekStart = toYmdUtc(cursor);
    const weekEnd = getWeekEnd(weekStart);
    const startLabel = new Date(`${weekStart}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    const endLabel = new Date(`${weekEnd}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    weeks.push({ weekStart, weekEnd, label: `${startLabel} - ${endLabel}` });
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }

  return weeks;
}

function formatSecondsCompact(seconds: number): string {
  if (!seconds) return '0m';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

async function fetchAllWorklogsForIssue(
  base: string,
  issueKey: string,
  headers: Record<string, string>,
  startedAfter: number,
  startedBefore: number,
): Promise<Array<Record<string, unknown>>> {
  const worklogs: Array<Record<string, unknown>> = [];
  let startAt = 0;
  const maxResults = 100;

  while (true) {
    const response = await axios.get(`${base}/rest/api/3/issue/${encodeURIComponent(issueKey)}/worklog`, {
      headers,
      timeout: 30000,
      params: {
        startAt,
        maxResults,
        startedAfter,
        startedBefore,
      },
    });

    const page = (response.data?.worklogs || []) as Array<Record<string, unknown>>;
    const total = Number(response.data?.total || page.length);
    worklogs.push(...page);
    startAt += page.length;
    if (page.length === 0 || startAt >= total) break;
  }

  return worklogs;
}

// GET /api/analytics/top-performers?month=6&year=2026&period=monthly&projectId=1
router.get('/top-performers', requireAuth, requireRole('superuser'), async (req: Request, res: Response): Promise<void> => {
  let params;
  try {
    params = parsePeriod(req);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid request';
    res.status(message === 'Project not found' ? 404 : 400).json({ error: message });
    return;
  }

  const { month, year, period, from, to, periodLabel, projectIdParam } = params;

  let projects: ProjectRow[];
  try {
    projects = getProjects(projectIdParam);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Project not found';
    res.status(message === 'Project not found' ? 404 : 400).json({ error: message });
    return;
  }

  type PerformerEntry = {
    assignee: string;
    ticketsDelivered: number;
    cycleTimeSumDays: number;
    cycleTimeCount: number;
    minCycleDays: number;
    maxCycleDays: number;
    tickets: Array<{ key: string; summary: string; project: string; cycleTimeDays: number | null; resolvedOn: string }>;
  };

  const performerMap = new Map<string, PerformerEntry>();
  const configuredAssigneeNames = new Set<string>();

  for (const project of projects) {
    const token = decrypt(project.jira_token);
    if (!project.jira_base_url || !project.jira_project_key || !token) continue;

    const base = project.jira_base_url.replace(/\/$/, '');
    const headers = buildJiraAuthHeader(token, project.jira_email);

    const assigneeIds = (project.jira_assignees || '').split(',').map((s: string) => s.trim()).filter(Boolean);
    const resolvedAssignees = assigneeIds.length > 0
      ? await resolveJiraAssignees(base, token, project.jira_email, assigneeIds).catch(() => assigneeIds.map(id => ({ accountId: id, displayName: id, emailAddress: '' })))
      : [];

    for (const assignee of resolvedAssignees) {
      configuredAssigneeNames.add(assignee.displayName);
      if (!performerMap.has(assignee.displayName)) {
        performerMap.set(assignee.displayName, {
          assignee: assignee.displayName,
          ticketsDelivered: 0,
          cycleTimeSumDays: 0,
          cycleTimeCount: 0,
          minCycleDays: Infinity,
          maxCycleDays: -Infinity,
          tickets: [],
        });
      }
    }

    const assigneeClause = assigneeIds.length > 0
      ? ` AND assignee in (${assigneeIds.map((id: string) => `"${id}"`).join(',')})`
      : '';

    const projClause = buildProjectClause(project.jira_project_key);
    const jql = `${projClause} AND issuetype != Epic AND statusCategory = Done AND resolutiondate >= "${from}" AND resolutiondate <= "${to}"${assigneeClause} ORDER BY resolutiondate DESC`;

    try {
      const resp = await axios.post(
        `${base}/rest/api/3/search/jql`,
        { jql, fields: ['summary', 'assignee', 'resolutiondate'], expand: 'changelog', maxResults: 500 },
        { headers, timeout: 30000 },
      );

      const issues = (resp.data?.issues || []) as Array<Record<string, unknown>>;

      for (const issue of issues) {
        const f = issue.fields as Record<string, unknown>;
        const assigneeObj = f.assignee as Record<string, unknown> | null;
        const displayName = (assigneeObj?.displayName as string) || 'Unassigned';
        const resolvedOn = ((f.resolutiondate as string) || '').slice(0, 10);

        const changelog = issue.changelog as { histories?: Array<Record<string, unknown>> } | undefined;
        const window = computeCycleWindow(changelog?.histories);
        const cycleEnd = window.end || (f.resolutiondate as string) || '';

        let cycleTimeDays: number | null = null;
        if (window.start && cycleEnd) {
          const diffMs = new Date(cycleEnd).getTime() - new Date(window.start).getTime();
          if (diffMs >= 0) cycleTimeDays = Math.round(diffMs / (1000 * 60 * 60 * 24) * 10) / 10;
        }

        if (!performerMap.has(displayName)) {
          performerMap.set(displayName, {
            assignee: displayName,
            ticketsDelivered: 0,
            cycleTimeSumDays: 0,
            cycleTimeCount: 0,
            minCycleDays: Infinity,
            maxCycleDays: -Infinity,
            tickets: [],
          });
        }

        const entry = performerMap.get(displayName)!;
        entry.ticketsDelivered++;
        entry.tickets.push({
          key: issue.key as string,
          summary: (f.summary as string) || '',
          project: project.name,
          cycleTimeDays,
          resolvedOn,
        });

        if (cycleTimeDays !== null) {
          entry.cycleTimeSumDays += cycleTimeDays;
          entry.cycleTimeCount++;
          if (cycleTimeDays < entry.minCycleDays) entry.minCycleDays = cycleTimeDays;
          if (cycleTimeDays > entry.maxCycleDays) entry.maxCycleDays = cycleTimeDays;
        }
      }
    } catch (err) {
      const axiosErr = err as { response?: { status?: number; data?: unknown }; message?: string };
      console.error(
        `[Analytics] Project "${project.name}" fetch failed: ${axiosErr?.message}`,
        axiosErr?.response?.status ? `HTTP ${axiosErr.response.status}` : '',
        axiosErr?.response?.data ? JSON.stringify(axiosErr.response.data).slice(0, 300) : '',
      );
    }
  }

  const performers = Array.from(performerMap.values())
    .map(p => ({
      assignee: p.assignee,
      ticketsDelivered: p.ticketsDelivered,
      avgCycleTimeDays: p.cycleTimeCount > 0 ? Math.round((p.cycleTimeSumDays / p.cycleTimeCount) * 10) / 10 : null,
      minCycleTimeDays: p.minCycleDays !== Infinity ? p.minCycleDays : null,
      maxCycleTimeDays: p.maxCycleDays !== -Infinity ? p.maxCycleDays : null,
      tickets: p.tickets,
    }))
    .sort((a, b) => (b.ticketsDelivered - a.ticketsDelivered) || a.assignee.localeCompare(b.assignee));

  res.json({
    month,
    year,
    from,
    to,
    period,
    periodLabel,
    performers,
    projectCount: projects.length,
    projectName: projectIdParam ? (projects[0]?.name ?? null) : null,
    configuredAssignees: Array.from(configuredAssigneeNames).sort(),
  });
});

router.get('/weekly-time', requireAuth, requireRole('superuser'), async (req: Request, res: Response): Promise<void> => {
  let params;
  try {
    params = parsePeriod(req);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid request';
    res.status(message === 'Project not found' ? 404 : 400).json({ error: message });
    return;
  }

  const { month, year, period, from, to, periodLabel, projectIdParam } = params;

  let projects: ProjectRow[];
  try {
    projects = getProjects(projectIdParam);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Project not found';
    res.status(message === 'Project not found' ? 404 : 400).json({ error: message });
    return;
  }

  const weeks = listWeeks(from, to);
  const configuredAssigneeNames = new Set<string>();

  type WeeklyTicket = {
    weekStart: string;
    key: string;
    summary: string;
    project: string;
    started: string;
    timeSpentSeconds: number;
    timeSpent: string;
  };

  type WeeklyEntry = {
    assignee: string;
    totalSeconds: number;
    weekTotals: Map<string, number>;
    tickets: WeeklyTicket[];
  };

  const weeklyMap = new Map<string, WeeklyEntry>();
  const rangeStartMs = parseYmdAsUtc(from).getTime() - 1;
  const rangeEndMs = parseYmdAsUtc(to).getTime() + (24 * 60 * 60 * 1000) - 1;

  for (const project of projects) {
    const token = decrypt(project.jira_token);
    if (!project.jira_base_url || !project.jira_project_key || !token) continue;

    const base = project.jira_base_url.replace(/\/$/, '');
    const headers = buildJiraAuthHeader(token, project.jira_email);
    const searchUrl = `${base}/rest/api/3/search/jql`;

    const assigneeIds = (project.jira_assignees || '').split(',').map((s: string) => s.trim()).filter(Boolean);
    const resolvedAssignees = assigneeIds.length > 0
      ? await resolveJiraAssignees(base, token, project.jira_email, assigneeIds).catch(() => assigneeIds.map(id => ({ accountId: id, displayName: id, emailAddress: '' })))
      : [];

    const allowedAccountIds = new Set(resolvedAssignees.map(assignee => assignee.accountId));
    const accountIdToName = new Map(resolvedAssignees.map(assignee => [assignee.accountId, assignee.displayName]));

    for (const assignee of resolvedAssignees) {
      configuredAssigneeNames.add(assignee.displayName);
      if (!weeklyMap.has(assignee.displayName)) {
        weeklyMap.set(assignee.displayName, {
          assignee: assignee.displayName,
          totalSeconds: 0,
          weekTotals: new Map<string, number>(),
          tickets: [],
        });
      }
    }

    const projClause = buildProjectClause(project.jira_project_key);
    const jql = `${projClause} AND issuetype != Epic AND worklogDate >= "${from}" AND worklogDate <= "${to}" ORDER BY updated DESC`;

    try {
      const issues = await fetchAllSearchIssues(searchUrl, headers, jql, ['summary']);

      // One request per issue, so fetch them concurrently instead of one after another.
      const worklogsByIssue = await mapWithConcurrency(issues, 8, async issue => {
        const issueKey = issue.key as string;
        try {
          return await fetchAllWorklogsForIssue(base, issueKey, headers, rangeStartMs, rangeEndMs);
        } catch (worklogError) {
          const axiosErr = worklogError as { response?: { status?: number; data?: unknown }; message?: string };
          console.error(
            `[Analytics] Worklog fetch failed for ${issueKey}: ${axiosErr?.message}`,
            axiosErr?.response?.status ? `HTTP ${axiosErr.response.status}` : '',
          );
          return null;
        }
      });

      for (let issueIndex = 0; issueIndex < issues.length; issueIndex += 1) {
        const issue = issues[issueIndex];
        const worklogs = worklogsByIssue[issueIndex];
        if (!worklogs) continue;
        const issueKey = issue.key as string;
        const fields = issue.fields as Record<string, unknown>;
        const summary = (fields.summary as string) || '';

        for (const worklog of worklogs) {
          const started = (worklog.started as string) || '';
          const startedDate = started.slice(0, 10);
          if (!startedDate || startedDate < from || startedDate > to) continue;

          const author = worklog.author as Record<string, unknown> | null;
          const accountId = (author?.accountId as string) || '';
          const displayName = accountIdToName.get(accountId) || (author?.displayName as string) || 'Unassigned';
          if (allowedAccountIds.size > 0 && accountId && !allowedAccountIds.has(accountId)) continue;
          if (allowedAccountIds.size > 0 && !accountId && !configuredAssigneeNames.has(displayName)) continue;

          if (!weeklyMap.has(displayName)) {
            weeklyMap.set(displayName, {
              assignee: displayName,
              totalSeconds: 0,
              weekTotals: new Map<string, number>(),
              tickets: [],
            });
          }

          const entry = weeklyMap.get(displayName)!;
          const timeSpentSeconds = Number(worklog.timeSpentSeconds || 0);
          if (timeSpentSeconds <= 0) continue;

          const weekStart = getWeekStart(startedDate);
          entry.totalSeconds += timeSpentSeconds;
          entry.weekTotals.set(weekStart, (entry.weekTotals.get(weekStart) || 0) + timeSpentSeconds);
          entry.tickets.push({
            weekStart,
            key: issueKey,
            summary,
            project: project.name,
            started,
            timeSpentSeconds,
            timeSpent: (worklog.timeSpent as string) || formatSecondsCompact(timeSpentSeconds),
          });
        }
      }
    } catch (err) {
      const axiosErr = err as { response?: { status?: number; data?: unknown }; message?: string };
      console.error(
        `[Analytics] Weekly time fetch failed for project "${project.name}": ${axiosErr?.message}`,
        axiosErr?.response?.status ? `HTTP ${axiosErr.response.status}` : '',
        axiosErr?.response?.data ? JSON.stringify(axiosErr.response.data).slice(0, 300) : '',
      );
    }
  }

  const assignees = Array.from(weeklyMap.values())
    .map(entry => ({
      assignee: entry.assignee,
      totalSeconds: entry.totalSeconds,
      totalDisplay: formatSecondsCompact(entry.totalSeconds),
      weeklyTotals: weeks.map(week => {
        const seconds = entry.weekTotals.get(week.weekStart) || 0;
        return {
          weekStart: week.weekStart,
          seconds,
          display: seconds > 0 ? formatSecondsCompact(seconds) : '0m',
        };
      }),
      tickets: entry.tickets.sort((a, b) => b.started.localeCompare(a.started)),
    }))
    .sort((a, b) => (b.totalSeconds - a.totalSeconds) || a.assignee.localeCompare(b.assignee));

  res.json({
    month,
    year,
    from,
    to,
    period,
    periodLabel,
    weeks,
    assignees,
    projectCount: projects.length,
    projectName: projectIdParam ? (projects[0]?.name ?? null) : null,
    configuredAssignees: Array.from(configuredAssigneeNames).sort(),
  });
});


router.get('/team-productivity', requireAuth, requireRole('superuser'), async (req: Request, res: Response): Promise<void> => {
  let params;
  try {
    params = parseDateRange(req);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid request';
    res.status(400).json({ error: message });
    return;
  }

  const { projectId, from, to } = params;
  let project: ProjectRow | undefined;
  try {
    project = getProjects(projectId)[0];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Project not found';
    res.status(message === 'Project not found' ? 404 : 400).json({ error: message });
    return;
  }

  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  const jiraToken = decrypt(project.jira_token);
  if (!project.jira_base_url || !project.jira_project_key || !jiraToken) {
    res.status(400).json({ error: 'Jira is not configured for this project.' });
    return;
  }

  const assigneeIds = (project.jira_assignees || '').split(',').map((value: string) => value.trim()).filter(Boolean);
  const resolvedAssignees = assigneeIds.length > 0
    ? await resolveJiraAssignees(project.jira_base_url, jiraToken, project.jira_email, assigneeIds).catch(() => assigneeIds.map(id => ({ accountId: id, displayName: id, emailAddress: '' })))
    : [];
  const mappingConfig = parseJiraGithubMappings(project.jira_github_mappings);

  type Entry = {
    accountId: string;
    name: string;
    role: string;
    githubLogin: string;
    totalPoints: number;
    storyCount: number;
    storyDefectCount: number;
    prodBugCount: number;
    taskCount: number;
    ticketCycleTimes: number[];
    prsCreated: number;
    prsMerged: number;
    totalCommentsReceivedExclSelf: number;
    totalCommits: number;
    prChangesRequestedByReviewer: number;
    prCycleTimes: number[];
  };

  const entries = new Map<string, Entry>();
  for (const assignee of resolvedAssignees) {
    const mapping = mappingConfig[assignee.accountId] || { githubLogin: '', role: '' };
    entries.set(assignee.accountId, {
      accountId: assignee.accountId,
      name: assignee.displayName,
      role: mapping.role || '',
      githubLogin: mapping.githubLogin || '',
      totalPoints: 0,
      storyCount: 0,
      storyDefectCount: 0,
      prodBugCount: 0,
      taskCount: 0,
      ticketCycleTimes: [],
      prsCreated: 0,
      prsMerged: 0,
      totalCommentsReceivedExclSelf: 0,
      totalCommits: 0,
      prChangesRequestedByReviewer: 0,
      prCycleTimes: [],
    });
  }

  const jiraHeaders = buildJiraAuthHeader(jiraToken, project.jira_email);
  const projClause = buildProjectClause(project.jira_project_key);
  const assigneeClause = assigneeIds.length > 0
    ? ` AND assignee in (${assigneeIds.map((id: string) => `"${id}"`).join(',')})`
    : '';
  const jiraJql = `${projClause} AND issuetype in (Story, Bug, Task, Defect) AND statusCategory = Done AND resolutiondate >= "${from}" AND resolutiondate <= "${to}"${assigneeClause} ORDER BY resolutiondate DESC`;

  try {
    const issues = await fetchAllSearchIssues(
      `${project.jira_base_url.replace(/\/$/, '')}/rest/api/3/search/jql`,
      jiraHeaders,
      jiraJql,
      ['summary', 'assignee', 'resolutiondate', 'issuetype', 'labels', 'customfield_10016', 'customfield_10028', 'customfield_10026'],
      'changelog',
    );

    for (const issue of issues) {
      const fields = issue.fields as Record<string, unknown>;
      const assignee = fields.assignee as Record<string, unknown> | null;
      const accountId = (assignee?.accountId as string) || '';
      if (!accountId || !entries.has(accountId)) continue;
      const entry = entries.get(accountId)!;
      const issueType = (((fields.issuetype as Record<string, unknown>)?.name as string) || '').trim();
      const issueTypeLower = issueType.toLowerCase();
      const summary = ((fields.summary as string) || '').toLowerCase();
      const labels = Array.isArray(fields.labels) ? (fields.labels as string[]).map(label => label.toLowerCase()) : [];
      const points = Number((fields.customfield_10016 as number | null) ?? (fields.customfield_10028 as number | null) ?? (fields.customfield_10026 as number | null) ?? 0);
      entry.totalPoints += Number.isFinite(points) ? points : 0;

      const prodBug = issueTypeLower.includes('prod bug') || labels.some(label => ['prod', 'production', 'live'].some(flag => label.includes(flag))) || summary.includes('prod bug') || summary.includes('production bug');
      if (issueTypeLower === 'story') entry.storyCount += 1;
      else if (issueTypeLower === 'task') entry.taskCount += 1;
      else if (issueTypeLower.includes('bug') || issueTypeLower.includes('defect')) {
        if (prodBug) entry.prodBugCount += 1;
        else entry.storyDefectCount += 1;
      }

      const changelog = issue.changelog as { histories?: Array<Record<string, unknown>> } | undefined;
      const window = computeCycleWindow(changelog?.histories);
      const cycleTime = daysBetween(window.start || '', window.end || (fields.resolutiondate as string) || '');
      if (cycleTime !== null) entry.ticketCycleTimes.push(cycleTime);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch Jira productivity data';
    res.status(502).json({ error: message });
    return;
  }

  const githubToken = decrypt(project.github_pat || '');
  const repos = (project.github_repos || '').split(',').map((value: string) => value.trim()).filter(Boolean);
  const mappedLogins = Array.from(new Set(Array.from(entries.values()).map(entry => entry.githubLogin).filter(Boolean)));

  if (githubToken && repos.length > 0 && mappedLogins.length > 0) {
    const githubHeaders = buildGithubHeaders(githubToken);
    const fromIso = startOfDayIso(from);
    const toIso = endOfDayIso(to);
    const loginToEntry = new Map(Array.from(entries.values()).filter(entry => entry.githubLogin).map(entry => [entry.githubLogin.toLowerCase(), entry]));

    for (const repo of repos) {
      let page = 1;
      let shouldStop = false;
      const detailTasks: Array<() => Promise<void>> = [];
      while (!shouldStop) {
        const response = await axios.get(`https://api.github.com/repos/${repo}/pulls`, {
          headers: githubHeaders,
          timeout: 30000,
          params: { state: 'all', sort: 'updated', direction: 'desc', per_page: 100, page },
        });
        const pulls = (response.data || []) as Array<Record<string, unknown>>;
        if (pulls.length === 0) break;

        for (const pr of pulls) {
          const updatedAt = String(pr.updated_at || '');
          const createdAt = String(pr.created_at || '');
          const mergedAt = String(pr.merged_at || '');
          const closedAt = String(pr.closed_at || '');
          if (updatedAt && updatedAt < fromIso && createdAt < fromIso && (!mergedAt || mergedAt < fromIso) && (!closedAt || closedAt < fromIso)) {
            shouldStop = true;
            continue;
          }

          const login = String((pr.user as Record<string, unknown> | null)?.login || '').toLowerCase();
          const entry = loginToEntry.get(login);
          if (!entry) continue;
          const prNumber = Number(pr.number || 0);
          if (!prNumber) continue;

          if (createdAt >= fromIso && createdAt <= toIso) entry.prsCreated += 1;
          if (mergedAt && mergedAt >= fromIso && mergedAt <= toIso) {
            entry.prsMerged += 1;
            const cycleTime = daysBetween(createdAt, mergedAt);
            if (cycleTime !== null) entry.prCycleTimes.push(cycleTime);
          }

          detailTasks.push(async () => {
          try {
            const [issueComments, reviewComments, reviews] = await Promise.all([
              fetchGithubPaged<Record<string, unknown>>(`https://api.github.com/repos/${repo}/issues/${prNumber}/comments`, githubHeaders, {}),
              fetchGithubPaged<Record<string, unknown>>(`https://api.github.com/repos/${repo}/pulls/${prNumber}/comments`, githubHeaders, {}),
              fetchGithubPaged<Record<string, unknown>>(`https://api.github.com/repos/${repo}/pulls/${prNumber}/reviews`, githubHeaders, {}),
            ]);

            const countIfRelevant = (authorLogin: string, created: string, body: string) => {
              if (!created || created < fromIso || created > toIso) return 0;
              if (!body.trim()) return 0;
              if (authorLogin.toLowerCase() === login) return 0;
              return 1;
            };

            for (const comment of issueComments) {
              entry.totalCommentsReceivedExclSelf += countIfRelevant(
                String((comment.user as Record<string, unknown> | null)?.login || ''),
                String(comment.created_at || ''),
                String(comment.body || ''),
              );
            }
            for (const comment of reviewComments) {
              entry.totalCommentsReceivedExclSelf += countIfRelevant(
                String((comment.user as Record<string, unknown> | null)?.login || ''),
                String(comment.created_at || ''),
                String(comment.body || ''),
              );
            }
            for (const review of reviews) {
              const authorLogin = String((review.user as Record<string, unknown> | null)?.login || '');
              const submittedAt = String(review.submitted_at || review.created_at || '');
              const body = String(review.body || '');
              entry.totalCommentsReceivedExclSelf += countIfRelevant(authorLogin, submittedAt, body);
              if (submittedAt >= fromIso && submittedAt <= toIso && authorLogin.toLowerCase() !== login && String(review.state || '').toUpperCase() === 'CHANGES_REQUESTED') {
                entry.prChangesRequestedByReviewer += 1;
              }
            }
          } catch (error) {
            const axiosErr = error as { response?: { status?: number }; message?: string };
            console.error(`[Analytics] Failed to inspect PR details for ${repo}#${prNumber}: ${axiosErr?.message}`, axiosErr?.response?.status ? `HTTP ${axiosErr.response.status}` : '');
          }
          });
        }

        if (pulls.length < 100) break;
        page += 1;
      }

      await mapWithConcurrency(detailTasks, 6, task => task());

      for (const login of mappedLogins) {
        const entry = loginToEntry.get(login.toLowerCase());
        if (!entry) continue;
        try {
          const commits = await fetchGithubPaged<Record<string, unknown>>(`https://api.github.com/repos/${repo}/commits`, githubHeaders, {
            author: login,
            since: fromIso,
            until: toIso,
          });
          entry.totalCommits += commits.length;
        } catch (error) {
          const axiosErr = error as { response?: { status?: number }; message?: string };
          console.error(`[Analytics] Failed to fetch commits for ${login} in ${repo}: ${axiosErr?.message}`, axiosErr?.response?.status ? `HTTP ${axiosErr.response.status}` : '');
        }
      }
    }
  }

  const rows = Array.from(entries.values())
    .map(entry => ({
      name: entry.name,
      role: entry.role,
      totalPoints: entry.totalPoints,
      storyCount: entry.storyCount,
      storyDefectCount: entry.storyDefectCount,
      prodBugCount: entry.prodBugCount,
      taskCount: entry.taskCount,
      avgTicketCycleTime: average(entry.ticketCycleTimes),
      medianTicketCycleTime: median(entry.ticketCycleTimes),
      prsCreated: entry.prsCreated,
      prsMerged: entry.prsMerged,
      totalCommentsReceivedExclSelf: entry.totalCommentsReceivedExclSelf,
      avgCommentsPerPrExclSelf: entry.prsCreated > 0 ? round1(entry.totalCommentsReceivedExclSelf / entry.prsCreated) : null,
      totalCommits: entry.totalCommits,
      prChangesRequestedByReviewer: entry.prChangesRequestedByReviewer,
      avgPrCycleTime: average(entry.prCycleTimes),
      medianPrCycleTime: median(entry.prCycleTimes),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  res.json({
    from,
    to,
    projectName: project.name,
    rows,
  });
});

// Comment/review summaries only change when the PR's updated_at changes, so reuse them across loads.
// This keeps repeat loads (and the previous-period comparison) from burning the GitHub rate limit.
type PrSize = { commits: number | null; additions: number | null; deletions: number | null; changedFiles: number | null };
const prReviewSummaryCache = new Map<string, { updatedAt: string; summary: ReturnType<typeof summarizePrReviews>; size: PrSize }>();

function getGithubRateLimitReset(error: unknown): string | null {
  const response = (error as { response?: { status?: number; headers?: Record<string, string> } })?.response;
  if (!response || (response.status !== 403 && response.status !== 429)) return null;
  const reset = Number(response.headers?.['x-ratelimit-reset']);
  const remaining = response.headers?.['x-ratelimit-remaining'];
  if (remaining === '0' && Number.isFinite(reset) && reset > 0) return new Date(reset * 1000).toISOString();
  return response.status === 429 ? new Date(Date.now() + 60000).toISOString() : null;
}

router.get('/pr-data', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const projectId = Number(req.query.projectId);
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();

  if (!projectId || Number.isNaN(projectId)) {
    res.status(400).json({ error: 'projectId is required' });
    return;
  }

  if (!isIsoDate(from) || !isIsoDate(to) || from > to) {
    res.status(400).json({ error: 'Valid from and to dates are required' });
    return;
  }

  if (!checkProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const project = db.prepare(
    'SELECT id, name, github_pat, github_repos, github_people FROM projects WHERE id = ? AND is_archived = 0'
  ).get(projectId) as { id: number; name: string; github_pat: string; github_repos: string; github_people: string } | undefined;

  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  const githubToken = decrypt(project.github_pat || '');
  const repos = (project.github_repos || '').split(',').map((value: string) => value.trim()).filter(Boolean);
  const selectedPeople = (project.github_people || '').split(',').map((value: string) => value.trim().toLowerCase()).filter(Boolean);

  if (!githubToken || repos.length === 0 || selectedPeople.length === 0) {
    res.json({ projectName: project.name, repos, selectedPeople, prs: [] });
    return;
  }

  type PrDataRow = {
    repo: string;
    prNumber: number;
    title: string;
    url: string;
    raisedBy: string;
    owner: string;
    state: 'open' | 'draft' | 'merged' | 'closed';
    createdAt: string;
    updatedAt: string;
    mergedAt: string | null;
    closedAt: string | null;
    firstReviewerCommentAt: string | null;
    latestOwnerCommentAt: string | null;
    firstHumanReviewAt: string | null;
    commentCount: number | null;
    approvalCount: number | null;
    commits: number | null;
    additions: number | null;
    deletions: number | null;
    changedFiles: number | null;
  };

  const githubHeaders = buildGithubHeaders(githubToken);
  const prs: PrDataRow[] = [];
  const failedRepos: string[] = [];
  let rateLimitedUntil: string | null = null;
  let githubAuthError = false;
  const fromIso = startOfDayIso(from);
  const toIso = endOfDayIso(to);

  type Candidate = Omit<PrDataRow, 'firstReviewerCommentAt' | 'latestOwnerCommentAt' | 'firstHumanReviewAt' | 'commentCount' | 'approvalCount' | 'commits' | 'additions' | 'deletions' | 'changedFiles'>;
  const candidates: Candidate[] = [];

  // Pulls are sorted by updated time (newest first) and every date we filter on is <= updated_at,
  // so paging can stop at the first page that reaches PRs last updated before the range starts.
  for (const repo of repos) {
    try {
      for (let page = 1; ; page += 1) {
        const response = await axios.get(`https://api.github.com/repos/${repo}/pulls`, {
          headers: githubHeaders,
          timeout: 30000,
          params: { state: 'all', sort: 'updated', direction: 'desc', per_page: 100, page },
        });
        const pulls = (response.data || []) as Array<Record<string, unknown>>;
        let reachedOlder = false;

        for (const pr of pulls) {
          const prNumber = Number(pr.number || 0);
          if (!prNumber) continue;

          const createdAt = String(pr.created_at || '');
          const updatedAt = String(pr.updated_at || '');
          const mergedAt = String(pr.merged_at || '') || null;
          const closedAt = String(pr.closed_at || '') || null;
          if (updatedAt && updatedAt < fromIso) reachedOlder = true;

          const ownerLogin = String((pr.user as Record<string, unknown> | null)?.login || '').trim();
          if (!ownerLogin || !selectedPeople.includes(ownerLogin.toLowerCase())) continue;

          const inRange = [createdAt, updatedAt, mergedAt || '', closedAt || ''].some(value => value && value >= fromIso && value <= toIso);
          if (!inRange) continue;

          const state = Boolean(pr.draft)
            ? 'draft'
            : mergedAt
              ? 'merged'
              : String(pr.state || '').toLowerCase() === 'closed'
                ? 'closed'
                : 'open';

          candidates.push({
            repo,
            prNumber,
            title: String(pr.title || ''),
            url: String(pr.html_url || ''),
            raisedBy: ownerLogin,
            owner: ownerLogin,
            state,
            createdAt,
            updatedAt,
            mergedAt,
            closedAt,
          });
        }

        if (reachedOlder || pulls.length < 100) break;
      }
    } catch (error) {
      const axiosErr = error as { response?: { status?: number }; message?: string };
      console.error(`[PR Data] Failed to fetch PRs for ${repo}: ${axiosErr?.message}`, axiosErr?.response?.status ? `HTTP ${axiosErr.response.status}` : '');
      rateLimitedUntil = rateLimitedUntil || getGithubRateLimitReset(error);
      // 401 means GitHub no longer accepts the saved token (expired, revoked or wrong).
      if (axiosErr?.response?.status === 401) githubAuthError = true;
      failedRepos.push(repo);
    }
  }

  // Fetch comments/reviews for each PR with limited concurrency instead of one PR at a time.
  const enriched: PrDataRow[] = new Array(candidates.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < candidates.length) {
      const index = nextIndex;
      nextIndex += 1;
      const candidate = candidates[index];
      const cacheKey = `${candidate.repo.toLowerCase()}#${candidate.prNumber}`;
      const cached = prReviewSummaryCache.get(cacheKey);
      const fresh = cached && cached.updatedAt === candidate.updatedAt ? cached : null;
      let summary: ReturnType<typeof summarizePrReviews> | null = fresh ? fresh.summary : null;
      let size: PrSize = fresh ? fresh.size : { commits: null, additions: null, deletions: null, changedFiles: null };
      if (!summary && !rateLimitedUntil) try {
        // The PR detail endpoint carries the commit count and size, which the PR list does not.
        const [issueComments, reviewComments, reviews, detail] = await Promise.all([
          fetchGithubPaged<Record<string, unknown>>(`https://api.github.com/repos/${candidate.repo}/issues/${candidate.prNumber}/comments`, githubHeaders, {}),
          fetchGithubPaged<Record<string, unknown>>(`https://api.github.com/repos/${candidate.repo}/pulls/${candidate.prNumber}/comments`, githubHeaders, {}),
          fetchGithubPaged<Record<string, unknown>>(`https://api.github.com/repos/${candidate.repo}/pulls/${candidate.prNumber}/reviews`, githubHeaders, {}),
          axios.get(`https://api.github.com/repos/${candidate.repo}/pulls/${candidate.prNumber}`, { headers: githubHeaders, timeout: 30000 })
            .then(response => response.data as Record<string, unknown>)
            .catch(() => null),
        ]);
        summary = summarizePrReviews(candidate.owner, issueComments, reviewComments, reviews);
        const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
        size = { commits: num(detail?.commits), additions: num(detail?.additions), deletions: num(detail?.deletions), changedFiles: num(detail?.changed_files) };
        // Only cache complete results, so a failed detail call is retried next time.
        if (size.commits !== null) prReviewSummaryCache.set(cacheKey, { updatedAt: candidate.updatedAt, summary, size });
      } catch (error) {
        rateLimitedUntil = rateLimitedUntil || getGithubRateLimitReset(error);
        const axiosErr = error as { response?: { status?: number }; message?: string };
        console.error(`[PR Data] Failed to inspect PR comments for ${candidate.repo}#${candidate.prNumber}: ${axiosErr?.message}`, axiosErr?.response?.status ? `HTTP ${axiosErr.response.status}` : '');
      }
      enriched[index] = {
        ...candidate,
        firstReviewerCommentAt: summary?.firstReviewerCommentAt ?? null,
        latestOwnerCommentAt: summary?.latestOwnerCommentAt ?? null,
        firstHumanReviewAt: summary?.firstHumanReviewAt ?? null,
        commentCount: summary?.commentCount ?? null,
        approvalCount: summary?.approvalCount ?? null,
        ...size,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, candidates.length) }, worker));
  prs.push(...enriched);

  prs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.repo.localeCompare(b.repo) || b.prNumber - a.prNumber);

  res.json({
    projectName: project.name,
    repos,
    selectedPeople,
    prs,
    failedRepos,
    rateLimitedUntil,
    githubAuthError,
  });
});

export default router;
