import { Router, Request, Response } from 'express';
import db from '../db/connection';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { hasProjectAccess as checkProjectAccess, requireProjectAccess } from '../middleware/projectAccess';
import { isIsoDate, jqlProjectClause } from '../services/validate';
import { decrypt } from '../services/crypto';
import { fetchJiraDashboard, fetchKanbanDashboard, JiraDashboardData, resolveJiraAssignees } from '../services/jira';
import axios from 'axios';
import { buildJiraAuthHeader } from '../services/jira';
import type { ReleaseBurndown } from '../services/releaseBurndown';
import { buildReleaseBurndown, fetchIssueChangelog, fetchReleaseIssues, RELEASE_END_DATE } from '../services/releaseBurndown';
import { findDevelopmentOwner, isHandedOverStatus } from '../services/doneOwnership';
import { mapWithConcurrency } from '../services/concurrency';
import { fetchProjectReleases, buildReleaseBounceReport, validReportDate } from '../services/releaseBounce';
import { addBounceComments } from '../services/releaseBounceComments';
import { fetchBounceRequirements, requirementsChangedSince } from '../services/releaseBounceRequirements';
import { analyzeBounce } from '../services/releaseBounceAnalysis';

const router = Router();
type EtaMap = Record<string, string>;
type ReleaseTicket = { id: string; key: string; summary: string; status: string };

const projectClause = jqlProjectClause;

function getTodayString(): string {
  return new Date().toISOString().slice(0, 10);
}

function getNextDayString(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function parseConfiguredStatuses(raw: string | undefined): string[] {
  return (raw || '').split(',').map(status => status.trim()).filter(Boolean);
}

function matchesConfiguredStatus(status: string, selectedStatuses: string[]): boolean {
  if (selectedStatuses.length === 0) return true;
  return selectedStatuses.some(selected => selected.toLowerCase() === status.toLowerCase());
}


function collectItemIds(data: {
  activeSprintItems?: Array<{ id: string }>;
  nextSprintItems?: Array<{ id: string }>;
  kanbanItems?: Array<{ id: string }>;
}): string[] {
  return Array.from(new Set([
    ...(data.activeSprintItems || []).map(item => item.id),
    ...(data.nextSprintItems || []).map(item => item.id),
    ...(data.kanbanItems || []).map(item => item.id),
  ].filter(Boolean)));
}

function getProjectEtaMap(projectId: number, itemIds: string[]): EtaMap {
  if (itemIds.length === 0) return {};

  const placeholders = itemIds.map(() => '?').join(',');
  const rows = db.prepare(
    `SELECT item_id, eta FROM ticket_etas WHERE project_id = ? AND item_id IN (${placeholders})`
  ).all(projectId, ...itemIds) as Array<{ item_id: string; eta: string }>;

  return rows.reduce<EtaMap>((acc, row) => {
    acc[row.item_id] = row.eta;
    return acc;
  }, {});
}

function getMultiProjectEtaMap(projectIds: number[], itemIds: string[]): EtaMap {
  if (projectIds.length === 0 || itemIds.length === 0) return {};

  const projectPlaceholders = projectIds.map(() => '?').join(',');
  const itemPlaceholders = itemIds.map(() => '?').join(',');
  const rows = db.prepare(
    `SELECT item_id, eta FROM ticket_etas WHERE project_id IN (${projectPlaceholders}) AND item_id IN (${itemPlaceholders})`
  ).all(...projectIds, ...itemIds) as Array<{ item_id: string; eta: string }>;

  return rows.reduce<EtaMap>((acc, row) => {
    acc[row.item_id] = row.eta;
    return acc;
  }, {});
}

function isValidEtaValue(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function normalizeDashboardData(data: Partial<JiraDashboardData>): JiraDashboardData {
  return {
    epics: Array.isArray(data.epics) ? data.epics : [],
    releaseTickets: Array.isArray(data.releaseTickets) ? data.releaseTickets : [],
    releaseBurndowns: data.releaseBurndowns || [],
    releaseError: data.releaseError || null,
    activeSprintName: data.activeSprintName ?? null,
    nextSprintName: data.nextSprintName ?? null,
    activeSprintItems: Array.isArray(data.activeSprintItems) ? data.activeSprintItems : [],
    nextSprintItems: Array.isArray(data.nextSprintItems) ? data.nextSprintItems : [],
    activeSprintMeta: data.activeSprintMeta ?? null,
    kanbanItems: Array.isArray(data.kanbanItems) ? data.kanbanItems : [],
  };
}

// Identifies the assignee list a kanban cache was fetched for, so adding or removing a
// team member invalidates today's cache instead of hiding their tickets until tomorrow.
function assigneeCacheKey(jiraAssignees: string): string {
  return (jiraAssignees || '').split(',').map(s => s.trim()).filter(Boolean).sort().join(',');
}

async function getConfiguredAssigneeNames(project: { jira_base_url: string; jira_email: string; jira_assignees: string }, token: string): Promise<string[]> {
  const assigneeIds = (project.jira_assignees || '').split(',').map((s: string) => s.trim()).filter(Boolean);
  if (assigneeIds.length === 0) return [];

  try {
    const resolved = await resolveJiraAssignees(project.jira_base_url, token, project.jira_email, assigneeIds);
    return resolved.map(assignee => assignee.displayName);
  } catch {
    return assigneeIds;
  }
}

// GET /api/projects/:id/dashboard
router.get('/:id/dashboard', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const projectId = Number(req.params.id);
  const forceRefresh = req.query.refresh === 'true';

  if (!checkProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const project = db.prepare(
    'SELECT id, name, jira_base_url, jira_project_key, jira_token, jira_email, jira_assignees, project_type, report_statuses, last_sync_at FROM projects WHERE id = ?'
  ).get(projectId) as {
    id: number; name: string; jira_base_url: string;
    jira_project_key: string; jira_token: string; jira_email: string;
    jira_assignees: string; project_type: string; report_statuses: string; last_sync_at: string | null;
  } | undefined;

  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }

  const today = getTodayString();
  const token = decrypt(project.jira_token);
  const configuredAssignees = await getConfiguredAssigneeNames(project, token);
  const selectedReportStatuses = parseConfiguredStatuses(project.report_statuses);

  // Try cache first (unless force refresh)
  if (!forceRefresh) {
    const cached = db.prepare(
      'SELECT data, fetched_at FROM jira_cache WHERE project_id = ? AND cache_date = ?'
    ).get(projectId, today) as { data: string; fetched_at: string } | undefined;

    if (cached) {
      const cachedData = JSON.parse(cached.data) as Record<string, unknown>;
      const isKanban = (project.project_type || 'scrum') === 'kanban';
      const isValid = isKanban
        ? 'kanbanItems' in cachedData
        : ('activeSprintItems' in cachedData && 'epics' in cachedData);
      const assigneesMatch = !isKanban || cachedData._assigneeKey === assigneeCacheKey(project.jira_assignees);
      if (isValid && assigneesMatch && Array.isArray(cachedData.releaseBurndowns) && !cachedData.releaseError) {
        const teamSize = (project.jira_assignees || '').split(',').filter((s: string) => s.trim()).length;
        const normalizedCachedData = normalizeDashboardData(cachedData as Partial<JiraDashboardData>);
        res.json({
          projectName: project.name,
          projectType: project.project_type || 'scrum',
          teamSize,
          configuredAssignees,
          selectedReportStatuses,
          lastRefreshed: cached.fetched_at,
          fromCache: true,
          ...normalizedCachedData
        });
        return;
      }
      // Old/mismatched cache format â€” fall through to re-fetch
    }
  }

  // No cache â€” check if Jira is configured
  if (!project.jira_base_url || !project.jira_project_key || !token) {
    const teamSize = (project.jira_assignees || '').split(',').filter((s: string) => s.trim()).length;
    res.json({
      projectName: project.name,
      projectType: project.project_type || 'scrum',
      teamSize,
      configuredAssignees,
      selectedReportStatuses,
      lastRefreshed: null,
      fromCache: false,
      unconfigured: true,
      epics: [],
      releaseTickets: [],
      releaseBurndowns: [],
      releaseError: null,
      activeSprintName: null,
      nextSprintName: null,
      activeSprintItems: [],
      nextSprintItems: [],
      activeSprintMeta: null,
      kanbanItems: []
    });
    return;
  }

  try {
    const isKanban = (project.project_type || 'scrum') === 'kanban';
    const assigneeIds = (project.jira_assignees || '').split(',').map((s: string) => s.trim()).filter(Boolean);
    const data = isKanban
      ? await fetchKanbanDashboard(project.jira_base_url, project.jira_project_key, token, project.jira_email, assigneeIds)
      : await fetchJiraDashboard(project.jira_base_url, project.jira_project_key, token, project.jira_email);
    const normalizedData = normalizeDashboardData(data);
    const now = new Date().toISOString();

    // Upsert cache
    db.prepare(`
      INSERT INTO jira_cache (project_id, cache_date, data, fetched_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, cache_date) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at
    `).run(projectId, today, JSON.stringify({ ...normalizedData, _assigneeKey: assigneeCacheKey(project.jira_assignees) }), now);

    // Update last_sync_at
    db.prepare('UPDATE projects SET last_sync_at = ? WHERE id = ?').run(now, projectId);

    res.json({
      projectName: project.name,
      projectType: project.project_type || 'scrum',
      teamSize: assigneeIds.length,
      configuredAssignees,
      selectedReportStatuses,
      lastRefreshed: now,
      fromCache: false,
      ...normalizedData
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch Jira data';
    res.status(502).json({ error: `Jira fetch failed: ${message}` });
  }
});

function getReleaseConnection(req: Request, res: Response) {
  const projectId = Number(req.params.id);
  if (!Number.isInteger(projectId) || projectId <= 0) { res.status(400).json({ error: 'Invalid project ID' }); return null; }
  if (!checkProjectAccess(req.user!.userId, req.user!.role, projectId)) { res.status(403).json({ error: 'Forbidden' }); return null; }
  const project = db.prepare('SELECT jira_base_url, jira_project_key, jira_token, jira_email FROM projects WHERE id = ?').get(projectId) as {
    jira_base_url: string; jira_project_key: string; jira_token: string; jira_email: string;
  } | undefined;
  if (!project) { res.status(404).json({ error: 'Project not found' }); return null; }
  const token = decrypt(project.jira_token);
  if (!project.jira_base_url || !project.jira_project_key || !token) { res.status(400).json({ error: 'Jira is not configured for this project' }); return null; }
  return { base: project.jira_base_url.replace(/\/$/, ''), projectKeys: project.jira_project_key, headers: buildJiraAuthHeader(token, project.jira_email) };
}

router.get('/:id/releases', requireAuth, async (req: Request, res: Response) => {
  try {
    const connection = getReleaseConnection(req, res);
    if (!connection) return;
    res.json(await fetchProjectReleases(connection.base, connection.projectKeys, connection.headers));
  } catch {
    res.status(502).json({ error: 'Could not load releases from Jira. Please try again.' });
  }
});

// Release burndown for any release of the project. Start/End are optional: without them the chart starts at the first
// development activity and ends on the release's own date in Jira (or the default release deadline).
router.get('/:id/release-burndown', requireAuth, async (req: Request, res: Response) => {
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  const releaseId = String(req.query.releaseId || '');
  if (!/^\d+$/.test(releaseId) || (from && !validReportDate(from)) || (to && !validReportDate(to)) || (from && to && from > to)) {
    res.status(400).json({ error: 'A release and valid Start/End dates (start on or before end) are required' }); return;
  }
  if (from && to && (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 > 800) {
    res.status(400).json({ error: 'Choose a range of 800 days or less' }); return;
  }
  try {
    const connection = getReleaseConnection(req, res);
    if (!connection) return;
    const releases = await fetchProjectReleases(connection.base, connection.projectKeys, connection.headers);
    const release = releases.find(option => option.id === releaseId);
    if (!release) { res.status(404).json({ error: 'Release not found in this project' }); return; }
    const config = { headers: connection.headers, timeout: 30000 };
    const statusResponse = await axios.get(`${connection.base}/rest/api/3/project/${encodeURIComponent(release.projectKey)}/statuses`, config);
    const statuses = (statusResponse.data as Array<{ statuses: Array<{ id: string; statusCategory: { key: string } }> }>).flatMap(t => t.statuses);
    const doneIds = new Set(statuses.filter(s => s.statusCategory.key === 'done').map(s => s.id));
    const issues = await fetchReleaseIssues(connection.base, releaseId, connection.headers);
    const defaultEnd = release.releaseDate || RELEASE_END_DATE;
    const id = `${connection.base}:${releaseId}`;
    let burndown = buildReleaseBurndown(id, release.name, issues, doneIds, new Date(), { startDate: from || null, endDate: to || defaultEnd });
    // No development activity found: fall back to the release's own start date in Jira so there is still a range to chart.
    if (!burndown.startDate && release.startDate) {
      burndown = buildReleaseBurndown(id, release.name, issues, doneIds, new Date(), { startDate: release.startDate, endDate: to || defaultEnd });
    }
    // "custom" means the user chose the dates, not that the release's own default end date was used.
    res.json({ ...burndown, custom: !!(from || to), defaultEndDate: defaultEnd });
  } catch {
    res.status(502).json({ error: 'Could not load the release history from Jira. Please try again.' });
  }
});

router.get('/:id/release-bounce-rate', requireAuth, async (req: Request, res: Response) => {
  const from = String(req.query.from || '');
  const to = String(req.query.to || '');
  const releaseId = String(req.query.releaseId || '');
  if (!validReportDate(from) || !validReportDate(to) || from > to || !/^\d+$/.test(releaseId)) {
    res.status(400).json({ error: 'A release and valid From/To dates are required' }); return;
  }
  try {
    const connection = getReleaseConnection(req, res);
    if (!connection) return;
    const releases = await fetchProjectReleases(connection.base, connection.projectKeys, connection.headers);
    const release = releases.find(option => option.id === releaseId);
    if (!release) { res.status(404).json({ error: 'Release not found in this project' }); return; }
    const issues = await fetchReleaseIssues(connection.base, releaseId, connection.headers);
    const report = buildReleaseBounceReport(issues, from, to);
    const bouncedKeys = new Set(report.tickets.filter(ticket => ticket.bouncedAt).map(ticket => ticket.key));
    const [tickets, requirements] = await Promise.all([
      addBounceComments(connection.base, report.tickets, connection.headers),
      fetchBounceRequirements(connection.base, issues.filter(issue => bouncedKeys.has(issue.key)), connection.headers),
    ]);
    const byKey = new Map(issues.map(issue => [issue.key, issue]));
    const analyzedTickets = tickets.map(ticket => {
      if (!ticket.bouncedAt) return ticket;
      const specification = requirements.get(ticket.key)!;
      specification.changedAfterAcceptance = requirementsChangedSince(byKey.get(ticket.key)!, ticket.acceptedAt, specification);
      return { ...ticket, requirements: specification, analysis: analyzeBounce(ticket, specification) };
    });
    res.json({ release, ...report, tickets: analyzedTickets });
  } catch {
    res.status(502).json({ error: 'Could not load complete release history from Jira. Please try again.' });
  }
});

// GET /api/projects/multi-dashboard?ids=1,2,3
router.get('/multi-dashboard', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const rawIds = (req.query.ids as string || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n) && n > 0);

  if (rawIds.length === 0) { res.status(400).json({ error: 'ids query param is required' }); return; }
  if (rawIds.length > 10)  { res.status(400).json({ error: 'Maximum 10 projects per request' }); return; }

  for (const id of rawIds) {
    if (!checkProjectAccess(user.userId, user.role, id)) {
      res.status(403).json({ error: `Forbidden: no access to project ${id}` }); return;
    }
  }

  const today = getTodayString();
  type ProjectRow = { id: number; name: string; jira_base_url: string; jira_project_key: string; jira_token: string; jira_email: string; jira_assignees: string; project_type: string; report_statuses: string; };
  type WorkItem  = Record<string, unknown>;
  type CacheData = { kanbanItems?: WorkItem[]; activeSprintItems?: WorkItem[]; nextSprintItems?: WorkItem[]; epics?: unknown[]; releaseTickets?: ReleaseTicket[]; releaseBurndowns?: ReleaseBurndown[]; releaseError?: string | null };

  const allKanbanItems: WorkItem[] = [];
  const allSprintItems: WorkItem[] = [];
  const allNextItems:   WorkItem[] = [];
  const allEpics:       unknown[]  = [];
  const allReleaseTickets: ReleaseTicket[] = [];
  const allReleaseBurndowns = new Map<string, ReleaseBurndown>();
  const releaseErrors = new Set<string>();
  const projectNames:   string[]   = [];
  let   totalTeamSize  = 0;
  let   lastRefreshed: string | null = null;
  let   allFromCache   = true;
  const configuredAssigneeNames = new Set<string>();
  const selectedReportStatuses = new Set<string>();

  for (const projectId of rawIds) {
    const project = db.prepare(
      'SELECT id, name, jira_base_url, jira_project_key, jira_token, jira_email, jira_assignees, project_type, report_statuses, team_availability FROM projects WHERE id = ?'
    ).get(projectId) as ProjectRow | undefined;
    if (!project) continue;

    projectNames.push(project.name);
    totalTeamSize += (project.jira_assignees || '').split(',').filter((s: string) => s.trim()).length;
    for (const status of parseConfiguredStatuses(project.report_statuses)) selectedReportStatuses.add(status);

    let cacheData: CacheData | null = null;
    const cached = db.prepare(
      'SELECT data, fetched_at FROM jira_cache WHERE project_id = ? AND cache_date = ?'
    ).get(projectId, today) as { data: string; fetched_at: string } | undefined;

    if (cached) {
      const parsed = JSON.parse(cached.data) as CacheData;
      const isKanban = (project.project_type || 'scrum') === 'kanban';
      const isValid  = isKanban ? 'kanbanItems' in parsed : ('activeSprintItems' in parsed && 'epics' in parsed);
      const assigneesMatch = !isKanban || (parsed as { _assigneeKey?: string })._assigneeKey === assigneeCacheKey(project.jira_assignees);
      if (isValid && assigneesMatch && Array.isArray(parsed.releaseBurndowns) && !parsed.releaseError) {
        cacheData = parsed;
        if (!lastRefreshed || cached.fetched_at > lastRefreshed) lastRefreshed = cached.fetched_at;
      }
    }

    const token = decrypt(project.jira_token);
    if (project.jira_base_url && project.jira_project_key && token) {
      const projectConfiguredAssignees = await getConfiguredAssigneeNames(project, token);
      for (const assignee of projectConfiguredAssignees) configuredAssigneeNames.add(assignee);
    }

    if (!cacheData) {
      allFromCache = false;
      if (!project.jira_base_url || !project.jira_project_key || !token) continue;
      try {
        const isKanban    = (project.project_type || 'scrum') === 'kanban';
        const assigneeIds = (project.jira_assignees || '').split(',').map((s: string) => s.trim()).filter(Boolean);
        const fetched     = isKanban
          ? await fetchKanbanDashboard(project.jira_base_url, project.jira_project_key, token, project.jira_email, assigneeIds)
          : await fetchJiraDashboard(project.jira_base_url, project.jira_project_key, token, project.jira_email);
        const normalizedFetched = normalizeDashboardData(fetched);
        const now = new Date().toISOString();
        db.prepare(`INSERT INTO jira_cache (project_id, cache_date, data, fetched_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(project_id, cache_date) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`)
          .run(projectId, today, JSON.stringify({ ...normalizedFetched, _assigneeKey: assigneeCacheKey(project.jira_assignees) }), now);
        cacheData = (normalizedFetched as unknown) as CacheData;
        if (!lastRefreshed || now > (lastRefreshed ?? '')) lastRefreshed = now;
      } catch (err) {
        console.error(`[MultiDashboard] Project ${projectId} failed:`, err instanceof Error ? err.message : err);
        continue;
      }
    }

    const tag = (items: WorkItem[] | undefined) =>
      (items || []).map(item => ({ ...item, _projectName: project.name }));

    if ((project.project_type || 'scrum') === 'kanban') {
      allKanbanItems.push(...tag(cacheData.kanbanItems));
    } else {
      allSprintItems.push(...tag(cacheData.activeSprintItems));
      allNextItems.push(...tag(cacheData.nextSprintItems));
    }
    allEpics.push(...(cacheData.epics || []));
    allReleaseTickets.push(...(cacheData.releaseTickets || []));
    for (const release of cacheData.releaseBurndowns || []) allReleaseBurndowns.set(release.id, release);
    if (cacheData.releaseError) releaseErrors.add(cacheData.releaseError);
  }

  res.json({
    projectName:       projectNames.join(' Â· '),
    projectType:       'kanban',
    teamSize:          totalTeamSize,
    configuredAssignees: Array.from(configuredAssigneeNames).sort(),
    selectedReportStatuses: Array.from(selectedReportStatuses).sort((a, b) => a.localeCompare(b)),
    lastRefreshed,
    fromCache:         allFromCache,
    epics:             allEpics,
    releaseTickets:    [...new Map(allReleaseTickets.map(ticket => [ticket.key, ticket])).values()],
    releaseBurndowns:  [...allReleaseBurndowns.values()],
    releaseError:      [...releaseErrors].join(' ') || null,
    activeSprintName:  null,
    nextSprintName:    null,
    activeSprintItems: [],
    nextSprintItems:   allNextItems,
    activeSprintMeta:  null,
    kanbanItems:       [...allKanbanItems, ...allSprintItems],
    _isMultiProject:   true,
    _projectCount:     projectNames.length,
  });
});

// POST /api/projects/:id/sync â€” force refresh (admin/superuser)
router.post('/:id/sync', requireAuth, requireRole('superuser', 'admin'), async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const projectId = Number(req.params.id);

  if (!checkProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  // Delete today's cache to force re-fetch
  db.prepare('DELETE FROM jira_cache WHERE project_id = ? AND cache_date = ?')
    .run(projectId, getTodayString());

  // Redirect logic â€” client should re-call dashboard endpoint
  res.json({ success: true, message: 'Cache cleared. Reload dashboard to fetch fresh data.' });
});

// GET /api/projects/:id/jira-debug â€” raw Jira field inspection (superuser/admin only)
// Returns the first issue's raw fields so you can see exactly what Jira is sending.
router.get('/:id/jira-debug', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, async (req: Request, res: Response): Promise<void> => {
  const projectId = Number(req.params.id);
  const project = db.prepare(
    'SELECT jira_base_url, jira_project_key, jira_token, jira_email FROM projects WHERE id = ?'
  ).get(projectId) as { jira_base_url: string; jira_project_key: string; jira_token: string; jira_email: string } | undefined;

  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  const token = decrypt(project.jira_token);
  if (!project.jira_base_url || !token) { res.status(400).json({ error: 'Not configured' }); return; }

  const base = project.jira_base_url.replace(/\/$/, '');
  const headers = buildJiraAuthHeader(token, project.jira_email);

  try {
    // Query an active sprint item (more representative than latest created)
    // Fall back to latest created if no active sprint
    const sprintResp = await axios.post(`${base}/rest/api/3/search/jql`, {
      jql: `${projectClause(project.jira_project_key)} AND sprint in openSprints() AND issuetype != Epic ORDER BY updated DESC`,
      fields: ['summary','status','issuetype','assignee','priority','parent',
               'customfield_10014','customfield_10016','customfield_10028','customfield_10026',
               'customfield_10020','labels','story_points'],
      maxResults: 1
    }, { headers, timeout: 10000 });

    const fallbackResp = sprintResp.data?.issues?.length === 0
      ? await axios.post(`${base}/rest/api/3/search/jql`, {
          jql: `${projectClause(project.jira_project_key)} ORDER BY created DESC`,
          fields: ['summary','status','issuetype','customfield_10016','customfield_10028','customfield_10026'],
          maxResults: 1
        }, { headers, timeout: 10000 })
      : null;

    const issue = sprintResp.data?.issues?.[0] ?? fallbackResp?.data?.issues?.[0];
    const f = issue?.fields || {};
    res.json({
      totalIssues: sprintResp.data?.total,
      sampleKey: issue?.key,
      issueType: f.issuetype?.name,
      status: f.status?.name,
      source: sprintResp.data?.issues?.length > 0 ? 'active sprint' : 'latest created',
      // Epic link strategies
      classicEpicLink_customfield_10014: f.customfield_10014 ?? null,
      nextGenParent: f.parent ? { key: f.parent.key, type: f.parent.fields?.issuetype?.name, summary: f.parent.fields?.summary } : null,
      // Story points â€” check all known fields
      storyPoints_customfield_10016: f.customfield_10016 ?? null,
      storyPoints_customfield_10028: f.customfield_10028 ?? null,
      storyPoints_customfield_10026: f.customfield_10026 ?? null,
      // All field keys for exploration
      allFieldKeys: Object.keys(f).filter(k => f[k] !== null).sort(),
    });
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number; data?: unknown }; message?: string };
    const status = axiosErr?.response?.status || 502;
    const message = axiosErr?.message || 'Failed';
    res.status(502).json({ error: message, jiraStatus: status });
  }
});

// GET /api/projects/:id/done-summary?from=YYYY-MM-DD&to=YYYY-MM-DD
// Returns tickets resolved in the date range grouped by assignee
router.get('/:id/done-summary', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const projectId = Number(req.params.id);
  const from = req.query.from as string | undefined;
  const to   = req.query.to   as string | undefined;

  if (!isIsoDate(from) || !isIsoDate(to)) {
    res.status(400).json({ error: 'from and to query params are required (YYYY-MM-DD)' });
    return;
  }

  if (!checkProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const project = db.prepare(
    'SELECT jira_base_url, jira_project_key, jira_token, jira_email, jira_assignees FROM projects WHERE id = ?'
  ).get(projectId) as { jira_base_url: string; jira_project_key: string; jira_token: string; jira_email: string; jira_assignees: string } | undefined;

  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  const token = decrypt(project.jira_token);
  if (!project.jira_base_url || !project.jira_project_key || !token) {
    res.json({ assignees: [] });
    return;
  }

  const base = project.jira_base_url.replace(/\/$/, '');
  const headers = buildJiraAuthHeader(token, project.jira_email);

  // Limit to the assignees configured in project settings (stored as comma-separated accountIds)
  const assigneeIds = (project.jira_assignees || '').split(',').map((s: string) => s.trim()).filter(Boolean);
  const assigneeClause = assigneeIds.length > 0
    ? ` AND assignee in (${assigneeIds.map((id: string) => `"${id}"`).join(',')})`
    : '';

  const toExclusive = getNextDayString(to);
  const jql = `${projectClause(project.jira_project_key)} AND issuetype != Epic AND statusCategory = Done AND status not in ("Won't Do", "Wont Do") AND resolutiondate >= "${from}" AND resolutiondate < "${toExclusive}"${assigneeClause} ORDER BY resolutiondate DESC`;

  type DoneTicket = {
    key: string; summary: string; resolvedOn: string;
    source: 'resolved' | 'development'; status: string; currentAssignee: string; acceptedOn?: string;
  };
  const map = new Map<string, { displayName: string; count: number; tickets: DoneTicket[] }>();
  const addTicket = (displayName: string, ticket: DoneTicket) => {
    if (!map.has(displayName)) map.set(displayName, { displayName, count: 0, tickets: [] });
    const entry = map.get(displayName)!;
    // One ticket counts once per person, even if it qualifies both as "resolved" and as "development owner".
    if (entry.tickets.some(existing => existing.key === ticket.key)) return;
    entry.count++;
    entry.tickets.push(ticket);
  };

  try {
    const resp = await axios.post(`${base}/rest/api/3/search/jql`, {
      jql,
      fields: ['summary', 'assignee', 'resolutiondate', 'status', 'issuetype', 'customfield_10014', 'parent'],
      maxResults: 500,
    }, { headers, timeout: 20000 });

    const issues = (resp.data?.issues || []) as Array<Record<string, unknown>>;

    // 1) Done in the period and currently assigned to the person.
    for (const issue of issues) {
      const f = issue.fields as Record<string, unknown>;
      const assigneeObj = f.assignee as Record<string, unknown> | null;
      const displayName = (assigneeObj?.displayName as string) || 'Unassigned';
      addTicket(displayName, {
        key: issue.key as string,
        summary: (f.summary as string) || '',
        resolvedOn: ((f.resolutiondate as string) || '').slice(0, 10),
        source: 'resolved',
        status: ((f.status as Record<string, unknown> | null)?.name as string) || '',
        currentAssignee: displayName,
      });
    }

    // 2) Development credit: tickets this person worked on that are now with someone else (Done, or waiting in
    //    Acceptance Testing). The owner is whoever held the ticket from In Progress until it went to Acceptance Testing.
    const configured = new Set(assigneeIds);
    try {
      const candidates: Array<Record<string, unknown>> = [];
      let nextPageToken: string | undefined;
      const handoverJql = `${projectClause(project.jira_project_key)} AND issuetype != Epic AND status CHANGED TO "Acceptance Testing" DURING ("${from}", "${toExclusive}") ORDER BY updated DESC`;
      do {
        const page = await axios.post(`${base}/rest/api/3/search/jql`, {
          jql: handoverJql, fields: ['summary', 'assignee', 'status', 'resolutiondate'], maxResults: 100,
          ...(nextPageToken ? { nextPageToken } : {}),
        }, { headers, timeout: 20000 });
        candidates.push(...((page.data?.issues || []) as Array<Record<string, unknown>>));
        nextPageToken = page.data?.nextPageToken as string | undefined;
      } while (nextPageToken && candidates.length < 500);

      const eligible = candidates.filter(issue => {
        const status = (issue.fields as Record<string, unknown>).status as { name?: string; statusCategory?: { key?: string } } | null;
        return isHandedOverStatus(status?.name || '', status?.statusCategory?.key);
      });

      await mapWithConcurrency(eligible, 6, async issue => {
        const f = issue.fields as Record<string, unknown>;
        const assigneeObj = f.assignee as { accountId?: string; displayName?: string } | null;
        try {
          const histories = await fetchIssueChangelog(base, issue.key as string, headers);
          const ownership = findDevelopmentOwner({
            currentAssignee: assigneeObj?.accountId ? { accountId: assigneeObj.accountId, displayName: assigneeObj.displayName || assigneeObj.accountId } : null,
            histories, from, to,
          });
          if (!ownership || (configured.size > 0 && !configured.has(ownership.owner.accountId))) return;
          addTicket(ownership.owner.displayName, {
            key: issue.key as string,
            summary: (f.summary as string) || '',
            resolvedOn: ((f.resolutiondate as string) || '').slice(0, 10),
            source: 'development',
            status: ((f.status as Record<string, unknown> | null)?.name as string) || '',
            currentAssignee: assigneeObj?.displayName || 'Unassigned',
            acceptedOn: ownership.acceptedAt.slice(0, 10),
          });
        } catch (error) {
          console.error(`[Done summary] Could not read history of ${String(issue.key)}: ${error instanceof Error ? error.message : error}`);
        }
      });
    } catch (error) {
      // The Acceptance Testing status may not exist in this project; the regular Done list is still valid.
      console.error(`[Done summary] Development-credit lookup skipped: ${error instanceof Error ? error.message : error}`);
    }

    const ticketDate = (ticket: DoneTicket) => ticket.acceptedOn || ticket.resolvedOn;
    for (const entry of map.values()) entry.tickets.sort((a, b) => ticketDate(b).localeCompare(ticketDate(a)) || a.key.localeCompare(b.key, undefined, { numeric: true }));
    const assignees = Array.from(map.values()).sort((a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName));
    const total = new Set(assignees.flatMap(a => a.tickets.map(t => t.key))).size;
    res.json({ assignees, total });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch Jira data';
    res.status(502).json({ error: `Jira fetch failed: ${message}` });
  }
});

// GET /api/projects/:id/daily-report
// Returns computed data for rendering the Daily Status Report for the current project
router.get('/:id/daily-report', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const projectId = Number(req.params.id);

  if (!checkProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const project = db.prepare(
    'SELECT id, name, jira_base_url, jira_project_key, jira_token, jira_email, jira_assignees, project_type, report_statuses, team_availability FROM projects WHERE id = ?'
  ).get(projectId) as {
    id: number; name: string; jira_base_url: string; jira_project_key: string;
    jira_token: string; jira_email: string; jira_assignees: string; project_type: string; report_statuses: string; team_availability: string;
  } | undefined;

  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  const token = decrypt(project.jira_token);
  if (!project.jira_base_url || !project.jira_project_key || !token) {
    res.status(400).json({ error: 'Project is not configured' });
    return;
  }

  // Lookup user display name
  const userRow = db.prepare('SELECT name FROM users WHERE id = ?').get(user.userId) as { name: string } | undefined;
  const preparedBy = userRow?.name || user.email;

  const today = getTodayString();

  type WorkItem = {
    key: string; summary: string; status: string; assignee: string;
    inProgressDate: string | null; codeReviewEnteredDate: string | null;
    isBlocked: boolean; resolutionDate: string | null; createdDate: string;
    priority: string; storyPoints: number;
  };

  // Load today's cached items
  const cached = db.prepare(
    'SELECT data FROM jira_cache WHERE project_id = ? AND cache_date = ?'
  ).get(projectId, today) as { data: string } | undefined;

  let items: WorkItem[] = [];
  if (cached) {
    const cacheData = JSON.parse(cached.data) as Record<string, unknown>;
    const isKanban = (project.project_type || 'scrum') === 'kanban';
    items = ((isKanban ? cacheData.kanbanItems : cacheData.activeSprintItems) as WorkItem[]) || [];
  }

  // Yesterday (skip weekend: Monday â†’ Friday)
  const yesterday = (() => {
    const d = new Date(today + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() - 2); // Sun â†’ Fri
    if (d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1); // Sat â†’ Fri
    return d.toISOString().slice(0, 10);
  })();

  const base    = project.jira_base_url.replace(/\/$/, '');
  const headers = buildJiraAuthHeader(token, project.jira_email);
  const assigneeIds = (project.jira_assignees || '').split(',').map((s: string) => s.trim()).filter(Boolean);
  const assigneeClause = assigneeIds.length > 0
    ? ` AND assignee in (${assigneeIds.map((id: string) => `"${id}"`).join(',')})`
    : '';

  const configuredAssignees = await getConfiguredAssigneeNames(project, token);
  const selectedReportStatuses = parseConfiguredStatuses(project.report_statuses);

  const visibleItems = items.filter(item => matchesConfiguredStatus(item.status, selectedReportStatuses));

  // Fetch tickets completed yesterday from Jira (live, not from cache)
  type CompletedItem = { key: string; summary: string; assignee: string; status: string };
  let completedYesterday: CompletedItem[] = [];
  try {
    const jql = `${projectClause(project.jira_project_key)} AND issuetype != Epic AND statusCategory = Done AND resolutiondate = "${yesterday}"${assigneeClause} ORDER BY updated DESC`;
    const resp = await axios.post(
      `${base}/rest/api/3/search/jql`,
      { jql, fields: ['summary', 'assignee', 'status'], maxResults: 100 },
      { headers, timeout: 15000 }
    );
    completedYesterday = ((resp.data?.issues || []) as Array<Record<string, unknown>>).map(issue => {
      const f = issue.fields as Record<string, unknown>;
      const a = f.assignee as Record<string, unknown> | null;
      return {
        key: issue.key as string,
        summary: (f.summary as string) || '',
        assignee: (a?.displayName as string) || 'Unassigned',
        status: ((f.status as Record<string, unknown>)?.name as string) || 'Done',
      };
    });
  } catch { /* non-fatal */ }

  // Status group matchers
  const match = (status: string, keywords: string[]) =>
    keywords.some(k => status.toLowerCase().includes(k));

  const GROUPS = {
    backlog:   ['backlog', 'open', 'new', 'to do', 'todo'],
    ready:     ['ready', 'selected for development'],
    dev:       ['in progress', 'in development', 'development'],
    cr:        ['code review', 'in review', 'peer review'],
    qa:        ['qa', 'testing', 'in qa', 'ready for qa'],
    uat:       ['uat', 'user acceptance', 'in uat', 'ready for uat'],
    done:      ['done', 'closed', 'resolved', 'completed'],
    blocked:   ['blocked', 'impediment', 'on hold'],
  };

  // Kanban snapshot â€” group open items by status
  const statusCountMap = new Map<string, number>();
  for (const item of visibleItems) {
    statusCountMap.set(item.status, (statusCountMap.get(item.status) || 0) + 1);
  }
  const kanbanSnapshot = Array.from(statusCountMap.entries())
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => b.count - a.count);

  // Work in Progress (In Progress â€” excludes "Selected for Development" and similar backlog/ready states)
  const inProgressToday = visibleItems
    .filter(item => (match(item.status, GROUPS.dev) && !match(item.status, GROUPS.ready)) || match(item.status, GROUPS.cr) || match(item.status, GROUPS.qa) || match(item.status, GROUPS.uat))
    .map(item => ({
      key: item.key,
      summary: item.summary,
      assignee: item.assignee,
      status: item.status,
      priority: item.priority,
      daysInProgress: item.inProgressDate
        ? Math.floor((Date.now() - new Date(item.inProgressDate).getTime()) / 86400000)
        : null,
    }))
    .sort((a, b) => {
      const rank = (status: string) => {
        const key = status.toLowerCase();
        if (match(key, GROUPS.cr)) return 1;
        if (match(key, GROUPS.dev) && !match(key, GROUPS.ready)) return 2;
        if (match(key, GROUPS.qa)) return 3;
        if (match(key, GROUPS.uat)) return 4;
        return 5;
      };

      const rankDiff = rank(a.status) - rank(b.status);
      if (rankDiff !== 0) return rankDiff;

      const daysA = a.daysInProgress ?? -1;
      const daysB = b.daysInProgress ?? -1;
      if (daysA !== daysB) return daysB - daysA;

      return a.key.localeCompare(b.key);
    });

  // Blockers
  const blockers = visibleItems
    .filter(item => item.isBlocked || match(item.status, GROUPS.blocked))
    .map(item => ({ key: item.key, summary: item.summary, assignee: item.assignee, status: item.status }));

  // Aging items (stuck in a working status â‰¥ 5 days)
  const AGING_DAYS = 5;
  const agingItems: Array<{ key: string; summary: string; assignee: string; status: string; daysInStatus: number }> = [];
  for (const item of visibleItems) {
    let startDate: string | null = null;
    if (match(item.status, GROUPS.dev)) startDate = item.inProgressDate;
    else if (match(item.status, GROUPS.cr)) startDate = item.codeReviewEnteredDate ?? item.inProgressDate;
    if (!startDate) continue;
    const days = Math.floor((Date.now() - new Date(startDate).getTime()) / 86400000);
    if (days >= AGING_DAYS) {
      agingItems.push({ key: item.key, summary: item.summary, assignee: item.assignee, status: item.status, daysInStatus: days });
    }
  }
  agingItems.sort((a, b) => b.daysInStatus - a.daysInStatus);

  // WIP counts
  const wip = {
    development: visibleItems.filter(i => match(i.status, GROUPS.dev)).length,
    codeReview:  visibleItems.filter(i => match(i.status, GROUPS.cr)).length,
    qa:          visibleItems.filter(i => match(i.status, GROUPS.qa)).length,
    uat:         visibleItems.filter(i => match(i.status, GROUPS.uat)).length,
  };

  // Team members should include the full configured roster, even if someone has no current ticket activity
  const teamMembers = Array.from(new Set([...configuredAssignees, ...items.map(i => i.assignee)]))
    .filter(a => a !== 'Unassigned')
    .sort();

  let configuredAvailability: Record<string, Record<string, boolean>> = {};
  try {
    const parsed = JSON.parse(project.team_availability || '{}') as Record<string, unknown>;
    const reportWeekStart = (() => {
      const reference = new Date(today + 'T12:00:00Z');
      const monday = new Date(reference);
      const day = monday.getUTCDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      monday.setUTCDate(monday.getUTCDate() + diffToMonday);
      return monday.toISOString().slice(0, 10);
    })();

    const normalizeWeek = (raw: unknown) => {
      const result: Record<string, Record<string, boolean>> = {};
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
      for (const member of teamMembers) {
        const days = (raw as Record<string, unknown>)[member];
        result[member] = {};
        if (!days || typeof days !== 'object' || Array.isArray(days)) continue;
        for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
          result[member][day] = Boolean((days as Record<string, unknown>)[day]);
        }
      }
      return result;
    };

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if ((parsed as Record<string, unknown>)[reportWeekStart]) {
        configuredAvailability = normalizeWeek((parsed as Record<string, unknown>)[reportWeekStart]);
      } else {
        configuredAvailability = normalizeWeek(parsed);
      }
    }
  } catch {
    configuredAvailability = {};
  }

  // Overall status
  const overallStatus = blockers.length >= 3 ? 'red' : blockers.length >= 1 ? 'amber' : 'green';
  const overallLabel  = { green: 'Green', amber: 'Amber', red: 'Red' }[overallStatus];
  const overallNote   = blockers.length === 0
    ? 'Delivery on track â€” no active blockers'
    : `${blockers.length} blocker(s) require attention`;

  const dateDisplay = new Date(today + 'T12:00:00Z').toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric'
  });

  res.json({
    projectName:       project.name,
    projectType:       project.project_type || 'scrum',
    date:              today,
    dateDisplay,
    yesterday,
    preparedBy,
    overallStatus,
    overallLabel,
    overallNote,
    selectedReportStatuses,
    kanbanSnapshot,
    completedYesterday,
    inProgressToday,
    blockers,
    agingItems,
    wip,
    teamMembers,
    configuredAvailability,
    totalOpenItems: visibleItems.length,
  });
});

export default router;


