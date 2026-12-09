import axios from 'axios';

export interface BounceComment {
  id: string;
  author: string;
  createdAt: string;
  updatedAt: string | null;
  body: string;
}

type AdfNode = { type?: string; text?: string; attrs?: Record<string, unknown>; content?: AdfNode[] };

// Plain text only: Jira markup must never become executable HTML in a report.
export function commentBodyText(body: unknown): string {
  if (typeof body === 'string') return body.trim();
  const visit = (node: AdfNode): string => {
    if (!node || typeof node !== 'object') return '';
    if (node.type === 'text') return node.text || '';
    if (node.type === 'hardBreak') return '\n';
    if (node.type === 'mention') return String(node.attrs?.text || '@user');
    if (node.type === 'emoji') return String(node.attrs?.text || node.attrs?.shortName || '');
    if (node.type === 'inlineCard' || node.type === 'blockCard') return String(node.attrs?.url || '');
    if (node.type === 'media' || node.type === 'mediaInline') return `[Attachment: ${String(node.attrs?.alt || 'see ticket in Jira')}]`;
    const text = (node.content || []).map(visit).join('');
    if (node.type === 'listItem') return `• ${text.trim()}\n`;
    if (node.type === 'tableCell' || node.type === 'tableHeader') return `${text.trim()}\t`;
    return text + (['paragraph', 'heading', 'codeBlock', 'blockquote', 'tableRow', 'rule'].includes(node.type || '') ? '\n' : '');
  };
  return visit(body as AdfNode).replace(/\n{3,}/g, '\n\n').trim();
}

type JiraComment = { id: string; author?: { displayName?: string }; created: string; updated?: string; body: unknown };

async function fetchCommentsBeforeBounce(base: string, key: string, bouncedAt: string, headers: Record<string, string>): Promise<BounceComment[]> {
  const comments = new Map<string, JiraComment>();
  let startAt = 0;
  // Read every page: the three most recent comments today may all be after the bounce.
  while (true) {
    const { data } = await axios.get(`${base}/rest/api/3/issue/${encodeURIComponent(key)}/comment`, {
      headers, timeout: 30000, params: { startAt, maxResults: 100 },
    });
    if (!Array.isArray(data.comments) || !Number.isInteger(data.total) || data.total < 0) throw new Error('Incomplete comments');
    for (const comment of data.comments as JiraComment[]) comments.set(comment.id, comment);
    startAt += data.comments.length;
    if (startAt >= data.total) break;
    if (!data.comments.length) throw new Error('Incomplete comments');
  }
  const cutoff = Date.parse(bouncedAt);
  return [...comments.values()]
    .filter(comment => Date.parse(comment.created) <= cutoff)
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created) || b.id.localeCompare(a.id, undefined, { numeric: true }))
    .slice(0, 3)
    .map(comment => ({
      id: comment.id, author: comment.author?.displayName || 'Unknown author',
      createdAt: new Date(comment.created).toISOString(),
      updatedAt: comment.updated && Number.isFinite(Date.parse(comment.updated)) && Date.parse(comment.updated) > Date.parse(comment.created)
        ? new Date(comment.updated).toISOString() : null,
      body: commentBodyText(comment.body) || '[No text content]',
    }));
}

export async function addBounceComments<T extends { key: string; bouncedAt: string | null }>(base: string, tickets: T[], headers: Record<string, string>) {
  const result: Array<T & { comments?: BounceComment[]; commentsError?: string }> = [];
  for (let index = 0; index < tickets.length; index += 6) {
    result.push(...await Promise.all(tickets.slice(index, index + 6).map(async ticket => {
      if (!ticket.bouncedAt) return ticket;
      try {
        return { ...ticket, comments: await fetchCommentsBeforeBounce(base, ticket.key, ticket.bouncedAt, headers) };
      } catch {
        return { ...ticket, commentsError: 'Comments could not be loaded from Jira. Click GO to retry.' };
      }
    })));
  }
  return result;
}
