import net from 'net';

/**
 * Jira base URLs are fetched server-side with stored credentials, so only known Jira hosts are allowed:
 * https://<site>.atlassian.net, plus any host listed in JIRA_ALLOWED_HOSTS (comma-separated).
 * Returns the normalised URL (no trailing slash), or null when it is not allowed.
 */
export function normalizeJiraBaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return null;
  const host = url.hostname.toLowerCase();
  if (net.isIP(host)) return null;
  const extra = (process.env.JIRA_ALLOWED_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
  const allowed = /^[a-z0-9-]+\.atlassian\.net$/.test(host) || extra.includes(host);
  if (!allowed) return null;
  return (url.origin + url.pathname).replace(/\/+$/, '');
}

export interface StoredJira { jira_base_url: string; jira_token: string; jira_email: string }

/**
 * Picks the URL/token/email to use for a request. A caller-supplied URL is only honoured together with a
 * caller-supplied token, so the stored token is never sent to a host the caller chose.
 */
export function resolveJiraTarget(
  stored: StoredJira,
  decryptToken: (v: string) => string,
  input: { baseUrl?: unknown; token?: unknown; email?: unknown },
): { baseUrl: string; token: string; email: string } | { error: string } {
  const suppliedToken = typeof input.token === 'string' && input.token && input.token !== '***' ? input.token : '';
  const suppliedUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
  const urlDiffers = suppliedUrl && suppliedUrl.replace(/\/+$/, '') !== (stored.jira_base_url || '').replace(/\/+$/, '');
  if (urlDiffers && !suppliedToken) return { error: 'Enter the API token again when changing the Jira URL.' };

  const baseUrl = normalizeJiraBaseUrl(suppliedUrl || stored.jira_base_url);
  if (!baseUrl) return { error: 'Jira URL must be an https://<site>.atlassian.net address.' };
  const token = suppliedToken || decryptToken(stored.jira_token);
  if (!token) return { error: 'Jira URL and API token are required.' };
  const email = typeof input.email === 'string' ? input.email : stored.jira_email;
  return { baseUrl, token, email };
}
