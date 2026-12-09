import { Router, Request, Response } from 'express';
import db from '../db/connection';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { hasProjectAccess, requireProjectAccess } from '../middleware/projectAccess';
import { normalizeJiraBaseUrl, resolveJiraTarget } from '../services/jiraUrl';
import { isJiraAccountIdList, parseProjectKeys } from '../services/validate';
import { encrypt, decrypt } from '../services/crypto';
import axios from 'axios';

const router = Router();
const HISTORY_START_WEEK = '2026-06-29';
const WEEKDAY_KEYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);

type GithubPersonSource = 'collaborator' | 'contributor' | 'owner';

type GithubPerson = {
  login: string;
  name: string;
  avatarUrl: string;
  source: GithubPersonSource;
};

function getWeekStart(dateStr: string): string {
  const reference = new Date(dateStr + 'T12:00:00');
  const monday = new Date(reference);
  const day = monday.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  monday.setDate(monday.getDate() + diffToMonday);
  const iso = monday.toISOString().slice(0, 10);
  return iso < HISTORY_START_WEEK ? HISTORY_START_WEEK : iso;
}

function normalizeWeeklyAvailability(raw: unknown): Record<string, Record<string, boolean>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, Record<string, boolean>> = {};
  for (const [member, days] of Object.entries(raw as Record<string, unknown>)) {
    if (!days || typeof days !== 'object' || Array.isArray(days)) continue;
    result[member] = {};
    for (const [day, unavailable] of Object.entries(days as Record<string, unknown>)) {
      if (!WEEKDAY_KEYS.has(day)) continue;
      result[member][day] = Boolean(unavailable);
    }
  }
  return result;
}

function parseTeamAvailabilityHistory(raw: string | null | undefined): Record<string, Record<string, Record<string, boolean>>> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const keys = Object.keys(parsed);
    const looksLikeHistory = keys.some(key => /^\d{4}-\d{2}-\d{2}$/.test(key));
    if (looksLikeHistory) {
      const result: Record<string, Record<string, Record<string, boolean>>> = {};
      for (const [weekStart, availability] of Object.entries(parsed)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) continue;
        result[getWeekStart(weekStart)] = normalizeWeeklyAvailability(availability);
      }
      return result;
    }
    return { [getWeekStart(new Date().toISOString().slice(0, 10))]: normalizeWeeklyAvailability(parsed) };
  } catch {
    return {};
  }
}

function buildJiraAuthHeader(token: string, email?: string): string {
  if (email && email.trim()) {
    const encoded = Buffer.from(email.trim() + ':' + token).toString('base64');
    return 'Basic ' + encoded;
  }
  return 'Bearer ' + token;
}

function buildGithubHeaders(token: string): Record<string, string> {
  return {
    Authorization: 'Bearer ' + token,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CR-Reporting',
  };
}

async function fetchGithubRepos(owner: string, token: string) {
  const headers = buildGithubHeaders(token);
  if (owner.trim()) {
    const normalizedOwner = owner.trim();
    const candidates = [
      'https://api.github.com/orgs/' + encodeURIComponent(normalizedOwner) + '/repos?per_page=100&sort=updated',
      'https://api.github.com/users/' + encodeURIComponent(normalizedOwner) + '/repos?per_page=100&sort=updated',
    ];
    for (const url of candidates) {
      try {
        const resp = await axios.get(url, { headers, timeout: 15000 });
        return (resp.data || []).map((repo: any) => ({
          id: Number(repo.id || 0),
          fullName: String(repo.full_name || ''),
          name: String(repo.name || ''),
          owner: String(repo.owner?.login || normalizedOwner),
          isPrivate: Boolean(repo.private),
        })).filter((repo: any) => repo.fullName);
      } catch (err: any) {
        if (err?.response?.status && err.response.status !== 404) throw err;
      }
    }
    return [];
  }
  const resp = await axios.get('https://api.github.com/user/repos?per_page=100&affiliation=owner,collaborator,organization_member&sort=updated', { headers, timeout: 15000 });
  return (resp.data || []).map((repo: any) => ({
    id: Number(repo.id || 0),
    fullName: String(repo.full_name || ''),
    name: String(repo.name || ''),
    owner: String(repo.owner?.login || ''),
    isPrivate: Boolean(repo.private),
  })).filter((repo: any) => repo.fullName);
}

async function fetchGithubPeopleForRepo(fullName: string, token: string): Promise<GithubPerson[]> {
  const headers = buildGithubHeaders(token);
  const people = new Map<string, GithubPerson>();
  const add = (user: any, source: GithubPersonSource) => {
    const login = typeof user?.login === 'string' ? user.login.trim() : '';
    if (!login) return;
    people.set(login, {
      login,
      name: typeof user?.name === 'string' && user.name.trim() ? user.name.trim() : login,
      avatarUrl: typeof user?.avatar_url === 'string' ? user.avatar_url : '',
      source,
    });
  };
  try {
    const repoResp = await axios.get('https://api.github.com/repos/' + fullName, { headers, timeout: 15000 });
    add(repoResp.data?.owner, 'owner');
  } catch {}
  try {
    const collabResp = await axios.get('https://api.github.com/repos/' + fullName + '/collaborators?per_page=100&affiliation=all', { headers, timeout: 15000 });
    for (const user of collabResp.data || []) add(user, 'collaborator');
  } catch (err: any) {
    if (err?.response?.status && ![403, 404].includes(err.response.status)) throw err;
  }
  try {
    const contribResp = await axios.get('https://api.github.com/repos/' + fullName + '/contributors?per_page=100', { headers, timeout: 15000 });
    for (const user of contribResp.data || []) {
      const login = typeof user?.login === 'string' ? user.login.trim() : '';
      if (!login || people.has(login)) continue;
      add(user, 'contributor');
    }
  } catch (err: any) {
    if (err?.response?.status && ![403, 404].includes(err.response.status)) throw err;
  }
  return Array.from(people.values()).sort((a, b) => a.login.localeCompare(b.login));
}

router.get('/', requireAuth, (req: Request, res: Response): void => {
  const user = req.user!;
  const rows = user.role === 'superuser'
    ? db.prepare('SELECT id, name, jira_base_url, jira_project_key, last_sync_at, is_archived FROM projects WHERE is_archived = 0 ORDER BY name').all()
    : db.prepare('SELECT p.id, p.name, p.jira_base_url, p.jira_project_key, p.last_sync_at, p.is_archived FROM projects p JOIN user_projects up ON up.project_id = p.id WHERE up.user_id = ? AND p.is_archived = 0 ORDER BY p.name').all(user.userId);
  res.json(rows);
});

router.post('/', requireAuth, requireRole('superuser'), (req: Request, res: Response): void => {
  const { name, jiraBaseUrl, jiraProjectKey, jiraToken, jiraEmail } = req.body as any;
  if (!name) {
    res.status(400).json({ error: 'Project name is required' });
    return;
  }
  if (jiraBaseUrl && !normalizeJiraBaseUrl(jiraBaseUrl)) { res.status(400).json({ error: 'Jira URL must be an https://<site>.atlassian.net address.' }); return; }
  if (jiraProjectKey && !parseProjectKeys(jiraProjectKey)) { res.status(400).json({ error: 'Invalid Jira project key.' }); return; }
  const result = db.prepare('INSERT INTO projects (name, jira_base_url, jira_project_key, jira_token, jira_email) VALUES (?, ?, ?, ?, ?)').run(name, jiraBaseUrl || '', jiraProjectKey || '', jiraToken ? encrypt(jiraToken) : '', jiraEmail || '') as any;
  res.status(201).json({ id: result.lastInsertRowid, name });
});

router.get('/:id', requireAuth, (req: Request, res: Response): void => {
  const user = req.user!;
  const projectId = Number(req.params.id);
  if (!hasProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const project = db.prepare('SELECT id, name, jira_base_url, jira_project_key, jira_email, jira_assignees, project_type, report_statuses, github_owner, github_repos, github_people, jira_github_mappings, team_availability, last_sync_at, is_archived FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.json(project);
});

router.put('/:id', requireAuth, requireRole('superuser', 'admin'), (req: Request, res: Response): void => {
  const user = req.user!;
  const projectId = Number(req.params.id);
  if (!hasProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const { name, jiraBaseUrl, jiraProjectKey, jiraToken, jiraEmail, jiraAssignees, projectType, reportStatuses, githubOwner, githubPat, githubRepos, githubPeople, jiraGithubMappings } = req.body as any;
  if (jiraBaseUrl && !normalizeJiraBaseUrl(jiraBaseUrl)) { res.status(400).json({ error: 'Jira URL must be an https://<site>.atlassian.net address.' }); return; }
  if (jiraProjectKey && !parseProjectKeys(jiraProjectKey)) { res.status(400).json({ error: 'Invalid Jira project key.' }); return; }
  const existing = db.prepare('SELECT name, jira_base_url, jira_token, jira_email, jira_assignees, project_type, report_statuses, github_owner, github_pat, github_repos, github_people, jira_github_mappings FROM projects WHERE id = ?').get(projectId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  if (jiraAssignees !== undefined && !isJiraAccountIdList(jiraAssignees)) { res.status(400).json({ error: 'Invalid Jira assignee list.' }); return; }
  // The stored token must not follow a changed URL, even to another *.atlassian.net site.
  const urlChanged = normalizeJiraBaseUrl(jiraBaseUrl || '') !== normalizeJiraBaseUrl(existing.jira_base_url || '');
  if (urlChanged && existing.jira_token && !(jiraToken && jiraToken !== '***')) {
    res.status(400).json({ error: 'Enter the API token again when changing the Jira URL.' });
    return;
  }
  db.prepare('UPDATE projects SET name = ?, jira_base_url = ?, jira_project_key = ?, jira_token = ?, jira_email = ?, jira_assignees = ?, project_type = ?, report_statuses = ?, github_owner = ?, github_pat = ?, github_repos = ?, github_people = ?, jira_github_mappings = ? WHERE id = ?').run(
    name || existing.name || '',
    jiraBaseUrl || '',
    jiraProjectKey || '',
    jiraToken && jiraToken !== '***' ? encrypt(jiraToken) : existing.jira_token,
    jiraEmail !== undefined ? jiraEmail : existing.jira_email,
    jiraAssignees !== undefined ? jiraAssignees : existing.jira_assignees,
    projectType && ['scrum', 'kanban'].includes(projectType) ? projectType : existing.project_type,
    reportStatuses !== undefined ? reportStatuses : existing.report_statuses,
    githubOwner !== undefined ? githubOwner : existing.github_owner,
    githubPat && githubPat !== '***' ? encrypt(githubPat) : existing.github_pat,
    githubRepos !== undefined ? githubRepos : existing.github_repos,
    githubPeople !== undefined ? githubPeople : existing.github_people,
    jiraGithubMappings !== undefined ? jiraGithubMappings : existing.jira_github_mappings,
    projectId,
  );
  res.json({ success: true });
});

router.get('/:id/team-availability', requireAuth, (req: Request, res: Response): void => {
  const user = req.user!;
  const projectId = Number(req.params.id);
  if (!hasProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const project = db.prepare('SELECT team_availability FROM projects WHERE id = ?').get(projectId) as any;
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.json({ availabilityHistory: parseTeamAvailabilityHistory(project.team_availability) });
});

router.put('/:id/team-availability', requireAuth, requireRole('superuser', 'admin'), (req: Request, res: Response): void => {
  const user = req.user!;
  const projectId = Number(req.params.id);
  if (!hasProjectAccess(user.userId, user.role, projectId)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const { weekStart, availability } = req.body as any;
  const normalizedWeekStart = weekStart ? getWeekStart(weekStart) : null;
  if (!normalizedWeekStart) {
    res.status(400).json({ error: 'weekStart is required' });
    return;
  }
  const existingHistory = parseTeamAvailabilityHistory((db.prepare('SELECT team_availability FROM projects WHERE id = ?').get(projectId) as any)?.team_availability);
  existingHistory[normalizedWeekStart] = normalizeWeeklyAvailability(availability);
  db.prepare('UPDATE projects SET team_availability = ? WHERE id = ?').run(JSON.stringify(existingHistory), projectId);
  res.json({ success: true });
});

router.delete('/:id', requireAuth, requireRole('superuser'), (req: Request, res: Response): void => {
  const projectId = Number(req.params.id);
  const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  db.prepare('DELETE FROM user_projects WHERE project_id = ?').run(projectId);
  db.prepare('DELETE FROM jira_cache WHERE project_id = ?').run(projectId);
  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
  res.json({ success: true });
});

router.post('/:id/test-connection', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, async (req: Request, res: Response): Promise<void> => {
  const project = db.prepare('SELECT jira_base_url, jira_token, jira_email FROM projects WHERE id = ?').get(Number(req.params.id)) as any;
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const { jiraBaseUrl: bodyUrl, jiraToken: bodyToken, jiraEmail: bodyEmail } = req.body as any;
  const target = resolveJiraTarget(project, decrypt, { baseUrl: bodyUrl, token: bodyToken, email: bodyEmail });
  if ('error' in target) {
    res.status(400).json({ error: target.error });
    return;
  }
  const testUrl = target.baseUrl, testToken = target.token, testEmail = target.email;
  try {
    await axios.get(testUrl.replace(/\/$/, '') + '/rest/api/3/myself', { headers: { Authorization: buildJiraAuthHeader(testToken, testEmail), Accept: 'application/json' }, timeout: 10000 });
    res.json({ success: true, message: 'Connection successful' });
  } catch (err: any) {
    const status = err?.response?.status;
    let message = err?.message || 'Connection failed';
    if (status === 401) message = '401 Unauthorized ? check your email and API token';
    else if (status === 403) message = '403 Forbidden ? token lacks required permissions';
    else if (status === 404) message = '404 Not Found ? check the Jira Base URL';
    res.json({ success: false, message });
  }
});

router.get('/:id/token-hint', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, (req: Request, res: Response): void => {
  const project = db.prepare('SELECT jira_token, jira_email, github_pat FROM projects WHERE id = ?').get(Number(req.params.id)) as any;
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const jira = decrypt(project.jira_token);
  const github = decrypt(project.github_pat);
  res.json({ hasToken: !!jira, masked: jira ? '***' + jira.slice(-4) : '', jiraEmail: project.jira_email || '', hasGithubPat: !!github, githubMasked: github ? '***' + github.slice(-4) : '' });
});

// Returns the saved GitHub PAT in clear text so a superuser can reveal/copy it from Project Settings.
router.get('/:id/github-pat', requireAuth, requireRole('superuser'), (req: Request, res: Response): void => {
  const project = db.prepare('SELECT github_pat FROM projects WHERE id = ?').get(Number(req.params.id)) as any;
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.set('Cache-Control', 'no-store');
  res.json({ githubPat: decrypt(project.github_pat) || '' });
});

router.get('/:id/jira-projects', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, async (req: Request, res: Response): Promise<void> => {
  const stored = db.prepare('SELECT jira_base_url, jira_token, jira_email FROM projects WHERE id = ?').get(Number(req.params.id)) as any;
  if (!stored) { res.status(404).json({ error: 'Project not found' }); return; }
  const target = resolveJiraTarget(stored, decrypt, { baseUrl: req.query.jiraBaseUrl, token: req.query.jiraToken, email: req.query.jiraEmail });
  if ('error' in target) { res.status(400).json({ error: target.error }); return; }
  const { baseUrl, token, email } = target;
  try {
    const resp = await axios.get(baseUrl + '/rest/api/3/project/search?maxResults=100&orderBy=name', { headers: { Authorization: buildJiraAuthHeader(token, email), Accept: 'application/json' }, timeout: 15000 });
    res.json({ projects: (resp.data?.values || []).map((p: any) => ({ key: p.key, name: p.name })) });
  } catch (err: any) {
    let message = err?.message || 'Failed to fetch Jira projects';
    if (err?.response?.status === 401) message = '401 Unauthorized ? check your email and API token';
    else if (err?.response?.status === 403) message = '403 Forbidden ? token lacks required permissions';
    res.status(502).json({ error: message });
  }
});

router.get('/:id/jira-assignees', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, async (req: Request, res: Response): Promise<void> => {
  const stored = db.prepare('SELECT jira_base_url, jira_project_key, jira_token, jira_email FROM projects WHERE id = ?').get(Number(req.params.id)) as any;
  if (!stored) { res.status(404).json({ error: 'Project not found' }); return; }
  const target = resolveJiraTarget(stored, decrypt, { baseUrl: req.query.jiraBaseUrl, token: req.query.jiraToken, email: req.query.jiraEmail });
  if ('error' in target) { res.status(400).json({ error: target.error }); return; }
  const { baseUrl, token, email } = target;
  const projectKeys = parseProjectKeys(String(req.query.jiraProjectKey || stored.jira_project_key || ''));
  if (!projectKeys) { res.status(400).json({ error: 'Invalid Jira project key.' }); return; }
  try {
    const userMap = new Map<string, { accountId: string; displayName: string; emailAddress: string }>();
    const headers = { Authorization: buildJiraAuthHeader(token, email), Accept: 'application/json' };
    const responses = projectKeys.length > 0
      ? await Promise.all(projectKeys.map((projectKey: string) => axios.get(baseUrl + '/rest/api/3/user/assignable/search?project=' + encodeURIComponent(projectKey) + '&maxResults=200', { headers, timeout: 15000 })))
      : [await axios.get(baseUrl + '/rest/api/3/users/search?maxResults=200', { headers, timeout: 15000 })];
    for (const resp of responses) {
      for (const user of (resp.data || [])) {
        if (user.accountType !== 'atlassian' || !user.active || !user.accountId) continue;
        userMap.set(user.accountId, { accountId: user.accountId, displayName: user.displayName, emailAddress: user.emailAddress || '' });
      }
    }
    res.json({ assignees: Array.from(userMap.values()).sort((a, b) => a.displayName.localeCompare(b.displayName)) });
  } catch (err: any) {
    let message = err?.message || 'Failed to fetch assignees';
    if (err?.response?.status === 401) message = '401 Unauthorized ? check your email and API token';
    else if (err?.response?.status === 403) message = '403 Forbidden ? token lacks required permissions';
    res.status(502).json({ error: message });
  }
});

router.get('/:id/jira-statuses', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, async (req: Request, res: Response): Promise<void> => {
  const stored = db.prepare('SELECT jira_base_url, jira_project_key, jira_token, jira_email FROM projects WHERE id = ?').get(Number(req.params.id)) as any;
  if (!stored) { res.status(404).json({ error: 'Project not found' }); return; }
  const target = resolveJiraTarget(stored, decrypt, { baseUrl: req.query.jiraBaseUrl, token: req.query.jiraToken, email: req.query.jiraEmail });
  if ('error' in target) { res.status(400).json({ error: target.error }); return; }
  const { baseUrl, token, email } = target;
  const projectKeys = parseProjectKeys(String(req.query.jiraProjectKey || stored.jira_project_key || ''));
  if (!projectKeys) { res.status(400).json({ error: 'Invalid Jira project key.' }); return; }
  try {
    const headers = { Authorization: buildJiraAuthHeader(token, email), Accept: 'application/json' };
    const statusSet = new Set<string>();
    const responses = projectKeys.length > 0 ? await Promise.all(projectKeys.map((projectKey: string) => axios.get(baseUrl + '/rest/api/3/project/' + encodeURIComponent(projectKey) + '/statuses', { headers, timeout: 15000 }))) : [];
    for (const resp of responses) {
      for (const issueType of (resp.data || [])) {
        for (const status of (issueType.statuses || [])) {
          const name = typeof status.name === 'string' ? status.name.trim() : '';
          if (name) statusSet.add(name);
        }
      }
    }
    res.json({ statuses: Array.from(statusSet).sort((a, b) => a.localeCompare(b)) });
  } catch (err: any) {
    let message = err?.message || 'Failed to fetch statuses';
    if (err?.response?.status === 401) message = '401 Unauthorized - check your email and API token';
    else if (err?.response?.status === 403) message = '403 Forbidden - token lacks required permissions';
    res.status(502).json({ error: message });
  }
});

router.get('/:id/github-repos', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, async (req: Request, res: Response): Promise<void> => {
  const stored = db.prepare('SELECT github_owner, github_pat FROM projects WHERE id = ?').get(Number(req.params.id)) as any;
  if (!stored) { res.status(404).json({ error: 'Project not found' }); return; }
  const owner = typeof req.query.githubOwner === 'string' ? req.query.githubOwner : (stored.github_owner || '');
  const token = typeof req.query.githubPat === 'string' && req.query.githubPat !== '***' ? req.query.githubPat : decrypt(stored.github_pat);
  if (!token) { res.status(400).json({ error: 'GitHub PAT is required.' }); return; }
  try {
    res.json({ repos: await fetchGithubRepos(owner, token) });
  } catch (err: any) {
    let message = err?.message || 'Failed to fetch GitHub repositories';
    if (err?.response?.status === 401) message = '401 Unauthorized - check your GitHub PAT';
    else if (err?.response?.status === 403) message = '403 Forbidden - token lacks required repository access';
    res.status(502).json({ error: message });
  }
});

router.get('/:id/github-people', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, async (req: Request, res: Response): Promise<void> => {
  const stored = db.prepare('SELECT github_pat, github_repos FROM projects WHERE id = ?').get(Number(req.params.id)) as any;
  if (!stored) { res.status(404).json({ error: 'Project not found' }); return; }
  const token = typeof req.query.githubPat === 'string' && req.query.githubPat !== '***' ? req.query.githubPat : decrypt(stored.github_pat);
  const reposRaw = typeof req.query.githubRepos === 'string' ? req.query.githubRepos : (stored.github_repos || '');
  const repos = reposRaw.split(',').map((repo: string) => repo.trim()).filter(Boolean);
  if (!token) { res.status(400).json({ error: 'GitHub PAT is required.' }); return; }
  if (repos.length === 0) { res.status(400).json({ error: 'Select at least one GitHub repository first.' }); return; }
  try {
    const people = new Map<string, GithubPerson>();
    for (const repo of repos) {
      for (const person of await fetchGithubPeopleForRepo(repo, token)) {
        if (!people.has(person.login)) people.set(person.login, person);
      }
    }
    res.json({ people: Array.from(people.values()).sort((a, b) => a.login.localeCompare(b.login)) });
  } catch (err: any) {
    let message = err?.message || 'Failed to fetch GitHub people';
    if (err?.response?.status === 401) message = '401 Unauthorized - check your GitHub PAT';
    else if (err?.response?.status === 403) message = '403 Forbidden - token lacks required repository access';
    else if (err?.response?.status === 404) message = '404 Not Found - one of the selected repositories could not be read';
    res.status(502).json({ error: message });
  }
});

export default router;
