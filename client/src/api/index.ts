import api from './client';
import type { AuthUser, Project, User, DashboardData, ReleaseBurndown } from '../types';

// Auth
export const login = (email: string, password: string) =>
  api.post<{ token: string; user: AuthUser; mustChangePassword?: boolean }>('/auth/login', { email, password });

export const changePassword = (currentPassword: string, newPassword: string) =>
  api.put<{ success: boolean }>('/auth/password', { currentPassword, newPassword });

// Projects
export const getProjects = () => api.get<Project[]>('/projects');

export const createProject = (data: { name: string; jiraBaseUrl: string; jiraProjectKey: string; jiraToken: string; jiraEmail: string }) =>
  api.post<{ id: number; name: string }>('/projects', data);

export const updateProject = (id: number, data: {
  name?: string; jiraBaseUrl?: string; jiraProjectKey?: string; jiraToken?: string; jiraEmail?: string;
  jiraAssignees?: string; projectType?: string; reportStatuses?: string;
  githubOwner?: string; githubPat?: string; githubRepos?: string; githubPeople?: string; jiraGithubMappings?: string;
}) =>
  api.put(`/projects/${id}`, data);

export const deleteProject = (id: number) =>
  api.delete(`/projects/${id}`);

export const getProject = (id: number) =>
  api.get<Project>(`/projects/${id}`);

export const testConnection = (id: number, formValues?: { jiraBaseUrl?: string; jiraToken?: string; jiraEmail?: string }) =>
  api.post<{ success: boolean; message: string }>(`/projects/${id}/test-connection`, formValues || {});

export const getTokenHint = (id: number) =>
  api.get<{ hasToken: boolean; masked: string; jiraEmail: string; hasGithubPat: boolean; githubMasked: string }>(`/projects/${id}/token-hint`);

export const getGithubPat = (id: number) =>
  api.get<{ githubPat: string }>(`/projects/${id}/github-pat`);

export interface JiraProject {
  key: string;
  name: string;
}

export interface JiraAssignee {
  accountId: string;
  displayName: string;
  emailAddress: string;
}

export interface GithubRepo {
  id: number;
  fullName: string;
  name: string;
  owner: string;
  isPrivate: boolean;
}

export interface GithubPerson {
  login: string;
  name: string;
  avatarUrl: string;
  source: 'collaborator' | 'contributor' | 'owner';
}

export interface AdoPrReviewer { name: string; vote: number; isRequired?: boolean; }
export interface AdoPrComment { author: string; text: string; status?: string; }
export interface AdoPr { id: number; repo: string; title: string; url: string; isDraft: boolean; createdBy: string; createdAt: string; sourceBranch: string; targetBranch: string; reviewers: AdoPrReviewer[]; commentCount: number; lastComment?: AdoPrComment | null; }

export interface PrDataRow {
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
  /** Size of the PR, from GitHub's PR detail. Null when it could not be loaded. */
  commits?: number | null;
  additions?: number | null;
  deletions?: number | null;
  changedFiles?: number | null;
}
export interface PrDataResponse {
  projectName: string | null;
  repos: string[];
  selectedPeople: string[];
  prs: PrDataRow[];
  failedRepos?: string[];
  rateLimitedUntil?: string | null;
  githubAuthError?: boolean;
}
export type WeeklyAvailabilityMap = Record<string, Record<string, boolean>>;
export type TeamAvailabilityHistoryMap = Record<string, WeeklyAvailabilityMap>;

export const getJiraStatuses = (id: number, formValues?: { jiraBaseUrl?: string; jiraToken?: string; jiraEmail?: string; jiraProjectKey?: string }) =>
  api.get<{ statuses: string[] }>(`/projects/${id}/jira-statuses`, { params: formValues });

export const getJiraProjects = (id: number, formValues?: { jiraBaseUrl?: string; jiraToken?: string; jiraEmail?: string }) =>
  api.get<{ projects: JiraProject[] }>(`/projects/${id}/jira-projects`, { params: formValues });

export const getJiraAssignees = (id: number, formValues?: { jiraBaseUrl?: string; jiraToken?: string; jiraEmail?: string; jiraProjectKey?: string }) =>
  api.get<{ assignees: JiraAssignee[] }>(`/projects/${id}/jira-assignees`, { params: formValues });

export const getGithubRepos = (id: number, formValues?: { githubOwner?: string; githubPat?: string }) =>
  api.get<{ repos: GithubRepo[] }>(`/projects/${id}/github-repos`, { params: formValues });

export const getGithubPeople = (id: number, formValues?: { githubPat?: string; githubRepos?: string }) =>
  api.get<{ people: GithubPerson[] }>(`/projects/${id}/github-people`, { params: formValues });

export const getProjectTeamAvailability = (id: number) =>
  api.get<{ availabilityHistory: TeamAvailabilityHistoryMap }>(`/projects/${id}/team-availability`);

export const saveProjectTeamAvailability = (id: number, weekStart: string, availability: WeeklyAvailabilityMap) =>
  api.put<{ success: boolean }>(`/projects/${id}/team-availability`, { weekStart, availability });

// Dashboard
export interface ReleaseOption {
  id: string; name: string; projectKey: string; startDate: string | null; releaseDate: string | null; released: boolean;
}
export interface ReleaseBounceReport {
  release: ReleaseOption;
  from: string; to: string; asOf: string;
  totalAcceptanceTickets: number; bouncedTickets: number; bounceRate: number | null;
  tickets: Array<{
    key: string; summary: string; status: string; acceptedAt: string; bouncedAt: string | null;
    comments?: Array<{ id: string; author: string; createdAt: string; updatedAt: string | null; body: string }>;
    commentsError?: string;
    requirements?: { sources: Array<{ field: string; text: string }>; changedAfterAcceptance: boolean; error?: string };
    analysis?: {
      method: string; reason: string; avoidability: string; summary: string;
      findings: Array<{ cause: string; missing: string; prevention: string; commentId: string; feedback: string; requirement: { field: string; excerpt: string } | null }>;
      limitations: string[];
    };
  }>;
}
export const getProjectReleases = (projectId: number) => api.get<ReleaseOption[]>(`/projects/${projectId}/releases`);
export const getReleaseBurndown = (projectId: number, releaseId: string, from?: string, to?: string) =>
  api.get<ReleaseBurndown>(`/projects/${projectId}/release-burndown`, { params: { releaseId, ...(from ? { from } : {}), ...(to ? { to } : {}) } });
export const getReleaseBounceRate = (projectId: number, releaseId: string, from: string, to: string) =>
  api.get<ReleaseBounceReport>(`/projects/${projectId}/release-bounce-rate`, { params: { releaseId, from, to } });

export const getDashboard = (projectId: number, forceRefresh = false) =>
  api.get<DashboardData>(`/projects/${projectId}/dashboard${forceRefresh ? '?refresh=true' : ''}`);

export const getMultiDashboard = (projectIds: number[]) =>
  api.get<DashboardData>('/projects/multi-dashboard', { params: { ids: projectIds.join(',') } });

export const saveTicketEta = (projectId: number, itemId: string, eta: string | null) =>
  api.put<{ success: boolean; eta: string | null }>(`/projects//ticket-etas/`, { eta });

export const syncProject = (projectId: number) =>
  api.post(`/projects/${projectId}/sync`);

export interface DoneTicket {
  key: string; summary: string; resolvedOn: string;
  /** 'resolved': done in the period and assigned to this person. 'development': this person developed it; it is now with someone else. */
  source?: 'resolved' | 'development';
  status?: string; currentAssignee?: string;
  /** Date the ticket was sent to Acceptance Testing (development credit only). */
  acceptedOn?: string;
}
export interface DoneAssignee { displayName: string; count: number; tickets: DoneTicket[]; }
export const getDoneSummary = (projectId: number, from: string, to: string) =>
  api.get<{ assignees: DoneAssignee[]; total: number }>(`/projects/${projectId}/done-summary`, { params: { from, to } });

export const getPrData = (projectId: number, from: string, to: string) =>
  api.get<PrDataResponse>('/analytics/pr-data', { params: { projectId, from, to } });

// Analytics
export interface AnalyticsTicket {
  key: string;
  summary: string;
  project: string;
  cycleTimeDays: number | null;
  resolvedOn: string;
}
export interface TopPerformer {
  assignee: string;
  ticketsDelivered: number;
  avgCycleTimeDays: number | null;
  minCycleTimeDays: number | null;
  maxCycleTimeDays: number | null;
  tickets: AnalyticsTicket[];
}
export type AnalyticsPeriod = 'monthly' | 'quarterly' | 'yearly' | 'ytd';

export interface TopPerformersResponse {
  month: number;
  year: number;
  from: string;
  to: string;
  period: AnalyticsPeriod;
  periodLabel: string;
  performers: TopPerformer[];
  projectCount: number;
  projectName: string | null;
  configuredAssignees: string[];
}
export interface WeeklyTimeWeek {
  weekStart: string;
  weekEnd: string;
  label: string;
}
export interface WeeklyTimeTotal {
  weekStart: string;
  seconds: number;
  display: string;
}
export interface WeeklyTimeTicket {
  weekStart: string;
  key: string;
  summary: string;
  project: string;
  started: string;
  timeSpentSeconds: number;
  timeSpent: string;
}
export interface WeeklyTimeAssignee {
  assignee: string;
  totalSeconds: number;
  totalDisplay: string;
  weeklyTotals: WeeklyTimeTotal[];
  tickets: WeeklyTimeTicket[];
}
export interface WeeklyTimeResponse {
  month: number;
  year: number;
  from: string;
  to: string;
  period: AnalyticsPeriod;
  periodLabel: string;
  weeks: WeeklyTimeWeek[];
  assignees: WeeklyTimeAssignee[];
  projectCount: number;
  projectName: string | null;
  configuredAssignees: string[];
}

export interface TeamProductivityRow {
  name: string;
  role: string;
  totalPoints: number;
  storyCount: number;
  storyDefectCount: number;
  prodBugCount: number;
  taskCount: number;
  avgTicketCycleTime: number | null;
  medianTicketCycleTime: number | null;
  prsCreated: number;
  prsMerged: number;
  totalCommentsReceivedExclSelf: number;
  avgCommentsPerPrExclSelf: number | null;
  totalCommits: number;
  prChangesRequestedByReviewer: number;
  avgPrCycleTime: number | null;
  medianPrCycleTime: number | null;
}
export interface TeamProductivityResponse {
  from: string;
  to: string;
  projectName: string | null;
  rows: TeamProductivityRow[];
}
export const getTopPerformers = (month: number, year: number, period: AnalyticsPeriod, projectId?: number) =>
  api.get<TopPerformersResponse>('/analytics/top-performers', {
    params: { month, year, period, ...(projectId ? { projectId } : {}) },
  });
export const getWeeklyTime = (month: number, year: number, period: AnalyticsPeriod, projectId?: number) =>
  api.get<WeeklyTimeResponse>('/analytics/weekly-time', {
    params: { month, year, period, ...(projectId ? { projectId } : {}) },
  });

export const getTeamProductivity = (projectId: number, from: string, to: string) =>
  api.get<TeamProductivityResponse>('/analytics/team-productivity', {
    params: { projectId, from, to },
  });

// Daily Status Report
export interface DailyReportSnapshot { status: string; count: number; }
export interface DailyReportItem    { key: string; summary: string; assignee: string; status?: string; priority?: string; daysInProgress?: number | null; daysInStatus?: number; }
export interface DailyReportData {
  projectName: string;
  projectType: string;
  date: string;
  dateDisplay: string;
  yesterday: string;
  preparedBy: string;
  overallStatus: 'green' | 'amber' | 'red';
  overallLabel: string;
  overallNote: string;
  selectedReportStatuses: string[];
  kanbanSnapshot: DailyReportSnapshot[];
  completedYesterday: DailyReportItem[];
  inProgressToday: DailyReportItem[];
  blockers: DailyReportItem[];
  agingItems: DailyReportItem[];
  wip: { development: number; codeReview: number; qa: number; uat: number };
  teamMembers: string[];
  configuredAvailability: WeeklyAvailabilityMap;
  totalOpenItems: number;
}
export const getDailyReport = (projectId: number) =>
  api.get<DailyReportData>(`/projects/${projectId}/daily-report`);

// Ollama AI Assistant
export const getOllamaModels = (ollamaUrl: string) =>
  api.get<{ models: string[] }>('/ollama/models', { params: { ollamaUrl } });

/** Streams an Ollama chat response token-by-token via fetch (axios lacks a clean
 *  incremental-chunk API in the browser). Replicates the shared axios instance's
 *  auth header and 401 handling manually since fetch bypasses its interceptors. */
export async function ollamaChatStream(
  data: { ollamaUrl: string; model: string; messages: Array<{ role: string; content: string }> },
  onToken: (token: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const token = localStorage.getItem('token');
  const res = await fetch('/api/ollama/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(data),
    signal,
  });

  if (res.status === 401) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login';
    throw new Error('Unauthorized');
  }

  if (!res.ok || !res.body) {
    let message = `Ollama request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch { /* not JSON — keep default message */ }
    throw new Error(message);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let nl: number;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let parsed: { message?: { content?: string }; done?: boolean; error?: string };
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (parsed.error) throw new Error(parsed.error);
      if (parsed.message?.content) onToken(parsed.message.content);
      if (parsed.done) return;
    }
  }
}

// Users
export const getUsers = () => api.get<User[]>('/users');

export const createUser = (data: { name: string; email: string; password: string; role: string; projectIds: number[] }) =>
  api.post('/users', data);

export const updateUser = (id: number, data: Partial<{ name: string; email: string; role: string; isActive: boolean; projectIds: number[]; password: string }>) =>
  api.put(`/users/${id}`, data);


