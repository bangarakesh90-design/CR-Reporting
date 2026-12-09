import axios from 'axios';

export const RELEASE_NAME = 'Cloudasset Phase 1';
export const RELEASE_END_DATE = '2026-09-30';

export interface ReleaseTicket {
  id: string;
  key: string;
  summary: string;
  status: string;
}

export interface ReleaseBurndown {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string;
  firstTicketKey: string | null;
  /** True when the caller chose the start and/or end date instead of the defaults. */
  custom?: boolean;
  defaultStartDate?: string | null;
  defaultEndDate?: string;
  totalTickets: number;
  completedTickets: number;
  remainingTickets: number;
  asOf: string;
  points: Array<{ date: string; ideal: number; actual: number | null }>;
}

type Status = { id: string; name: string; statusCategory: { key: string } };
type Change = { field: string; from: string | null; fromString: string | null; to: string | null; toString: string | null };
type History = { created: string; items: Change[] };
export type ReleaseIssue = {
  id: string;
  key: string;
  fields: { summary: string; created: string; status: Status };
  histories: History[];
};

const isDevelopment = (name: string | null) =>
  /^(in progress|in development|development|developing|development in progress|in dev)$/i.test((name || '').trim());
const day = (timestamp: string) => new Date(timestamp).toISOString().slice(0, 10);

// Reconstruct daily status for the current release scope. Future actuals stay empty.
// `options` lets the caller pick the chart's start/end dates; by default the start is the first development
// activity and the end is the release deadline.
export function buildReleaseBurndown(
  id: string, name: string, issues: ReleaseIssue[], doneStatusIds: Set<string>, now = new Date(),
  options: { startDate?: string | null; endDate?: string | null } = {}
): ReleaseBurndown {
  const asOf = now.toISOString();
  const today = day(asOf);
  const timelines = issues.map(issue => {
    const changes = issue.histories.flatMap(h => h.items
      .filter(item => item.field === 'status')
      .map(item => ({ ...item, at: new Date(h.created).toISOString() })))
      .sort((a, b) => a.at.localeCompare(b.at));
    const initial = changes[0]
      ? { id: changes[0].from, name: changes[0].fromString }
      : { id: issue.fields.status.id, name: issue.fields.status.name };
    const firstDev = isDevelopment(initial.name) ? issue.fields.created
      : changes.find(c => isDevelopment(c.toString))?.at;
    return { issue, changes, initial, firstDev: firstDev ? new Date(firstDev).toISOString() : null };
  });
  const first = timelines.filter(t => t.firstDev && t.firstDev <= asOf)
    .sort((a, b) => a.firstDev!.localeCompare(b.firstDev!))[0];
  const defaultStartDate = first?.firstDev ? day(first.firstDev) : null;
  const startDate = options.startDate || defaultStartDate;
  const endDate = options.endDate || RELEASE_END_DATE;
  const custom = !!(options.startDate || options.endDate);
  const isDone = (id: string | null, name: string | null) => id && doneStatusIds.has(id)
    || /^(done|closed|resolved|complete|completed|won't fix)$/i.test(name || '');
  const completedTickets = issues.filter(i => i.fields.status.statusCategory.key === 'done').length;
  const remainingAt = (date: string) => {
    const cutoff = date === today ? asOf : date + 'T23:59:59.999Z';
    const completed = timelines.filter(t => {
      if (new Date(t.issue.fields.created).toISOString() > cutoff) return false;
      let status = t.initial;
      for (const change of t.changes) {
        if (change.at > cutoff) break;
        status = { id: change.to, name: change.toString };
      }
      return isDone(status.id, status.name);
    }).length;
    return issues.length - completed;
  };
  const points: ReleaseBurndown['points'] = [];
  if (startDate && startDate <= endDate) {
    const start = Date.parse(startDate + 'T00:00:00Z');
    const end = Date.parse(endDate + 'T00:00:00Z');
    const totalDays = (end - start) / 86400000;
    // With the default range the ideal line starts from the whole release. When the start date is chosen, it starts from
    // what is actually left on that day, so a late start still gives a meaningful target.
    const baseline = options.startDate && startDate <= today ? remainingAt(startDate) : issues.length;
    for (let offset = 0; offset <= totalDays; offset++) {
      const date = new Date(start + offset * 86400000).toISOString().slice(0, 10);
      const actual: number | null = date <= today ? remainingAt(date) : null;
      points.push({ date, ideal: totalDays === 0 ? 0 : Math.round(baseline * (1 - offset / totalDays) * 10) / 10, actual });
    }
  }
  return {
    id, name, startDate, endDate, custom, defaultStartDate, defaultEndDate: RELEASE_END_DATE,
    firstTicketKey: first?.issue.key || null,
    totalTickets: issues.length, completedTickets, remainingTickets: issues.length - completedTickets,
    asOf, points,
  };
}

export async function fetchReleaseIssues(base: string, versionId: string, headers: Record<string, string>): Promise<ReleaseIssue[]> {
  if (!/^\d+$/.test(versionId)) throw new Error('Invalid release ID');
  const config = { headers, timeout: 30000 };
  const issues: ReleaseIssue[] = [];
  let nextPageToken: string | undefined;
  do {
    const response = await axios.post(`${base}/rest/api/3/search/jql`, {
      jql: `fixVersion = ${versionId} AND issuetype != Epic ORDER BY key ASC`,
      fields: ['summary', 'status', 'created'], maxResults: 100,
      ...(nextPageToken ? { nextPageToken } : {}),
    }, config);
    issues.push(...response.data.issues);
    nextPageToken = response.data.nextPageToken;
  } while (nextPageToken);

  // Search expansion can truncate history; use the paginated changelog endpoint.
  // Limit concurrency to avoid flooding Jira for large releases.
  for (let i = 0; i < issues.length; i += 6) {
    await Promise.all(issues.slice(i, i + 6).map(async issue => {
      issue.histories = await fetchIssueChangelog(base, issue.key, headers);
    }));
  }
  return issues;
}

/** Full status/assignee history of one issue. The search API can truncate expanded changelogs, so page the changelog endpoint. */
export async function fetchIssueChangelog(base: string, issueKey: string, headers: Record<string, string>): Promise<History[]> {
  const histories: History[] = [];
  let startAt = 0;
  while (true) {
    const response = await axios.get(`${base}/rest/api/3/issue/${encodeURIComponent(issueKey)}/changelog`, {
      headers, timeout: 30000, params: { startAt, maxResults: 100 },
    });
    const values = response.data.values as History[];
    histories.push(...values);
    startAt += values.length;
    if (response.data.isLast || startAt >= response.data.total) break;
    if (!values.length) throw new Error('Jira returned an incomplete release history');
  }
  return histories;
}

export async function fetchReleaseData(base: string, projectKey: string, headers: Record<string, string>) {
  const releaseTickets: ReleaseTicket[] = [];
  const releaseBurndowns: ReleaseBurndown[] = [];
  const config = { headers, timeout: 30000 };
  for (const key of [...new Set(projectKey.split(',').map(k => k.trim()).filter(Boolean))]) {
    const versions = await axios.get(`${base}/rest/api/3/project/${encodeURIComponent(key)}/versions`, config);
    const matches = (versions.data as Array<{ id: string; name: string }>).filter(v =>
      v.name.toLowerCase().replace(/[^a-z0-9]/g, '') === RELEASE_NAME.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (!matches.length) continue;
    const statusResponse = await axios.get(`${base}/rest/api/3/project/${encodeURIComponent(key)}/statuses`, config);
    const statuses = (statusResponse.data as Array<{ statuses: Status[] }>).flatMap(t => t.statuses);
    const doneIds = new Set(statuses.filter(s => s.statusCategory.key === 'done').map(s => s.id));
    for (const version of matches) {
      const issues = await fetchReleaseIssues(base, version.id, headers);
      releaseTickets.push(...issues.map(i => ({ id: i.id, key: i.key, summary: i.fields.summary, status: i.fields.status.name })));
      releaseBurndowns.push(buildReleaseBurndown(`${base}:${version.id}`, version.name, issues, doneIds));
    }
  }
  return { releaseTickets, releaseBurndowns, releaseError: null as string | null };
}

export async function fetchReleaseDataSafely(base: string, projectKey: string, headers: Record<string, string>) {
  try {
    return await fetchReleaseData(base, projectKey, headers);
  } catch {
    return { releaseTickets: [] as ReleaseTicket[], releaseBurndowns: [] as ReleaseBurndown[],
      releaseError: 'Cloudasset Phase 1 could not be loaded from Jira. Refresh to try again.' };
  }
}
