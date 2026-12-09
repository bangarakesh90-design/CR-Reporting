import axios from 'axios';
import type { ReleaseIssue } from './releaseBurndown';
import { commentBodyText } from './releaseBounceComments';

export interface BounceRequirements {
  sources: Array<{ field: string; text: string }>;
  changedAfterAcceptance: boolean;
  error?: string;
}

export async function fetchBounceRequirements(base: string, issues: ReleaseIssue[], headers: Record<string, string>): Promise<Map<string, BounceRequirements>> {
  const requirements = new Map<string, BounceRequirements>();
  if (!issues.length) return requirements;
  let fields: Array<{ id: string; name: string }>;
  try {
    const { data } = await axios.get(`${base}/rest/api/3/field`, { headers, timeout: 30000 });
    fields = data.filter((field: { id: string; name: string; schema?: { type?: string } }) => field.id === 'description'
      || (field.schema?.type === 'string' && /acceptance criteria|requirements?/i.test(field.name)));
    if (!fields.some(field => field.id === 'description')) fields.unshift({ id: 'description', name: 'Description' });
  } catch {
    for (const issue of issues) requirements.set(issue.key, { sources: [], changedAfterAcceptance: false, error: 'Requirement fields could not be loaded from Jira. Click GO to retry.' });
    return requirements;
  }
  for (let index = 0; index < issues.length; index += 6) {
    await Promise.all(issues.slice(index, index + 6).map(async issue => {
      try {
        const { data } = await axios.get(`${base}/rest/api/3/issue/${encodeURIComponent(issue.key)}`, {
          headers, timeout: 30000, params: { fields: fields.map(field => field.id).join(',') },
        });
        if (!data.fields || typeof data.fields !== 'object') throw new Error('Missing requirements');
        const sources = fields.map(field => ({ field: field.name, text: commentBodyText(data.fields[field.id]) })).filter(source => source.text);
        requirements.set(issue.key, { sources, changedAfterAcceptance: false });
      } catch {
        requirements.set(issue.key, { sources: [], changedAfterAcceptance: false, error: 'Ticket requirements could not be loaded from Jira. Click GO to retry.' });
      }
    }));
  }
  return requirements;
}

export function requirementsChangedSince(issue: ReleaseIssue, acceptedAt: string, requirements: BounceRequirements): boolean {
  const names = new Set(['description', ...requirements.sources.map(source => source.field.toLowerCase())]);
  return issue.histories.some(history => Date.parse(history.created) >= Date.parse(acceptedAt)
    && history.items.some(item => names.has(item.field.toLowerCase())));
}
