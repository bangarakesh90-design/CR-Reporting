export const ROLES = ['superuser', 'admin', 'viewer'] as const;
export type RoleName = typeof ROLES[number];

export const isRole = (value: unknown): value is RoleName => typeof value === 'string' && (ROLES as readonly string[]).includes(value);
export const isIsoDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
export const isJiraKey = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(value);
export const isEmail = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(value);
export const isId = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

export const PASSWORD_MIN_LENGTH = 12;
/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  if (password.length > 128) return 'Password is too long';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) return 'Password must include upper-case, lower-case and a digit';
  return null;
}

/** Splits a comma-separated project key list and rejects anything that is not a plain Jira key. */
export function parseProjectKeys(raw: unknown): string[] | null {
  if (typeof raw !== 'string') return null;
  const keys = raw.split(',').map(k => k.trim()).filter(Boolean);
  return keys.every(isJiraKey) ? keys : null;
}

const safeJiraKeys = (raw: string): string[] => raw.split(',').map(k => k.trim()).filter(isJiraKey);

/** JQL project clause built only from plain Jira keys, so a stored value can never alter the query. */
export function jqlProjectClause(rawKeys: string): string {
  const keys = safeJiraKeys(rawKeys || '');
  if (keys.length === 0) return 'project = ""';
  if (keys.length === 1) return `project = "${keys[0]}"`;
  return `project in (${keys.map(k => `"${k}"`).join(',')})`;
}

/** Jira account IDs are alphanumeric with : _ - separators. */
export const isJiraAccountIdList = (raw: unknown): boolean =>
  typeof raw === 'string' && raw.split(',').map(s => s.trim()).filter(Boolean).every(id => /^[A-Za-z0-9:_-]{1,128}$/.test(id));
