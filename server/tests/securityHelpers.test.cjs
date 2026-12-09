const assert = require('node:assert/strict');
const test = require('node:test');
const { normalizeJiraBaseUrl, resolveJiraTarget } = require('../src/services/jiraUrl');
const v = require('../src/services/validate');

test('Jira URL allow-list', () => {
  assert.equal(normalizeJiraBaseUrl('https://cloudpermit.atlassian.net/'), 'https://cloudpermit.atlassian.net');
  for (const bad of ['http://x.atlassian.net', 'https://evil.example.com', 'https://169.254.169.254', 'https://user:pw@x.atlassian.net', 'https://x.atlassian.net.evil.com', 'https://localhost:8080', '', null]) {
    assert.equal(normalizeJiraBaseUrl(bad), null, String(bad));
  }
});

test('stored token never follows a caller-chosen URL', () => {
  const stored = { jira_base_url: 'https://a.atlassian.net', jira_token: 'enc', jira_email: 'a@b.c' };
  const dec = () => 'SECRET';
  assert.ok('error' in resolveJiraTarget(stored, dec, { baseUrl: 'https://evil.atlassian.net' }));
  assert.equal(resolveJiraTarget(stored, dec, {}).token, 'SECRET');
  assert.equal(resolveJiraTarget(stored, dec, { baseUrl: 'https://b.atlassian.net', token: 'mine' }).token, 'mine');
});

test('validators', () => {
  assert.ok(v.isIsoDate('2026-02-28')); assert.ok(!v.isIsoDate('2026-02-30')); assert.ok(!v.isIsoDate('2026-01-01" OR 1=1'));
  assert.equal(v.jqlProjectClause('CR, CRQA'), 'project in ("CR","CRQA")');
  assert.equal(v.jqlProjectClause('CR" OR project = "X'), 'project = ""');
  assert.ok(!v.isEmail('a@b.com,c@d.com')); assert.ok(v.isEmail('a@b.com'));
  assert.ok(v.passwordProblem('short')); assert.equal(v.passwordProblem('Str0ngPassword!!'), null);
  assert.ok(!v.isJiraAccountIdList('abc", "def'));
});
