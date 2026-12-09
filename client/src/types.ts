export type Role = 'superuser' | 'admin' | 'viewer';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: Role;
}

export interface Project {
  id: number;
  name: string;
  jira_base_url: string;
  jira_project_key: string;
  jira_email: string;
  jira_assignees: string;
  project_type: string;
  report_statuses: string;
  github_owner: string;
  github_repos: string;
  github_people: string;
  jira_github_mappings: string;
  team_availability?: string;
  last_sync_at: string | null;
  is_archived: number;
}

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  is_active: number;
  created_at: string;
  projects: string | null;
  project_ids: string | null;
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
  _projectId?: number;
  _projectName?: string;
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
  /** First move into In Progress / In Progress Dev. */
  cycleStartDate?: string | null;
  /** First move into Acceptance Testing after the cycle started. */
  acceptanceTestingDate?: string | null;
  timeTracking: {
    originalEstimate: string | null;
    originalEstimateSeconds: number | null;
    remainingEstimate: string | null;
    remainingEstimateSeconds: number | null;
    timeSpent: string | null;
    timeSpentSeconds: number | null;
  } | null;
}

export interface JiraReleaseTicket {
  id: string;
  key: string;
  summary: string;
  status: string;
}

export interface JiraSprintMeta {
  sprintId: number;
  startDate: string | null;
  endDate: string | null;
  committedPoints: number;
  completedPoints: number;
}

export interface ReleaseBurndown {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string;
  firstTicketKey: string | null;
  custom?: boolean;
  defaultStartDate?: string | null;
  defaultEndDate?: string;
  totalTickets: number;
  completedTickets: number;
  remainingTickets: number;
  asOf: string;
  points: Array<{ date: string; ideal: number; actual: number | null }>;
}

export interface DashboardData {
  projectName: string;
  projectType: string;
  teamSize: number;
  configuredAssignees: string[];
  selectedReportStatuses: string[];
  lastRefreshed: string | null;
  fromCache: boolean;
  unconfigured?: boolean;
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
  etaByItemId: Record<string, string>;
}
