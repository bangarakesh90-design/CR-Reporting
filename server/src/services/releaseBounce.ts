import axios from 'axios';
import type { ReleaseIssue } from './releaseBurndown';

export interface ReleaseOption {
  id: string;
  name: string;
  projectKey: string;
  startDate: string | null;
  releaseDate: string | null;
  released: boolean;
}

export async function fetchProjectReleases(base: string, projectKeys: string, headers: Record<string, string>): Promise<ReleaseOption[]> {
  const releases: ReleaseOption[] = [];
  for (const key of [...new Set(projectKeys.split(',').map(k => k.trim()).filter(Boolean))]) {
    const response = await axios.get(`${base}/rest/api/3/project/${encodeURIComponent(key)}/versions`, { headers, timeout: 30000 });
    for (const version of response.data as Array<{ id: string; name: string; startDate?: string; releaseDate?: string; released?: boolean }>) {
      releases.push({ id: version.id, name: version.name, projectKey: key, startDate: version.startDate || null, releaseDate: version.releaseDate || null, released: !!version.released });
    }
  }
  return releases.sort((a, b) => Number(a.released) - Number(b.released) || a.name.localeCompare(b.name));
}

export function validReportDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function buildReleaseBounceReport(issues: ReleaseIssue[], from: string, to: string) {
  if (!validReportDate(from) || !validReportDate(to) || from > to) throw new Error('Invalid date range');
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T23:59:59.999Z`);
  const normalize = (value: string | null) => (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const tickets: Array<{ key: string; summary: string; status: string; acceptedAt: string; bouncedAt: string | null }> = [];
  const seen = new Set<string>();
  for (const issue of issues) {
    if (seen.has(issue.id)) continue;
    seen.add(issue.id);
    const changes = issue.histories.flatMap(history => history.items
      .filter(item => item.field === 'status')
      .map(item => ({ ...item, time: Date.parse(history.created) })))
      .filter(change => Number.isFinite(change.time))
      .sort((a, b) => a.time - b.time);
    const initialStatus = changes.length ? changes[0].fromString : issue.fields.status.name;
    const entries = changes.map(change => ({ time: change.time, status: normalize(change.toString) }));
    if (normalize(initialStatus) === 'acceptance testing') entries.unshift({ time: Date.parse(issue.fields.created), status: 'acceptance testing' });
    const acceptedIndex = entries.findIndex(event => event.status === 'acceptance testing' && event.time >= start && event.time <= end);
    if (acceptedIndex < 0) continue;
    const accepted = entries[acceptedIndex];
    const bounced = entries.slice(acceptedIndex + 1).find(event => event.status === 'bounced' && event.time >= accepted.time && event.time <= end);
    tickets.push({ key: issue.key, summary: issue.fields.summary, status: issue.fields.status.name,
      acceptedAt: new Date(accepted.time).toISOString(), bouncedAt: bounced ? new Date(bounced.time).toISOString() : null });
  }
  tickets.sort((a, b) => Number(!!b.bouncedAt) - Number(!!a.bouncedAt) || a.key.localeCompare(b.key, undefined, { numeric: true }));
  const bouncedTickets = tickets.filter(ticket => ticket.bouncedAt).length;
  return { from, to, asOf: new Date().toISOString(), totalAcceptanceTickets: tickets.length, bouncedTickets,
    bounceRate: tickets.length ? Math.round(bouncedTickets / tickets.length * 10000) / 100 : null, tickets };
}
