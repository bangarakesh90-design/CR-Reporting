const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios').default;
const { analyzeBounce } = require('../src/services/releaseBounceAnalysis');
const { fetchBounceRequirements, requirementsChangedSince } = require('../src/services/releaseBounceRequirements');
const requirements = { sources: [{ field: 'Description', text: 'Category search must return matching names anywhere in the name, including a partial search term.' }], changedAfterAcceptance: false };
const ticket = (body, overrides = {}) => ({ acceptedAt: '2026-09-01T10:00:00Z', bouncedAt: '2026-09-05T10:00:00Z', comments: [{ id: '10', author: 'Tester', createdAt: '2026-09-05T09:00:00Z', updatedAt: null, body }], ...overrides });

test('compares defect feedback with a requirement excerpt while keeping cause and avoidability provisional', () => {
  const result = analyzeBounce(ticket('Category search does not return matching names anywhere in the name; only searches from the beginning.'), requirements);
  assert.equal(result.reason, 'Possible missed requirement');
  assert.match(result.avoidability, /Potentially/);
  assert.equal(result.findings[0].requirement.excerpt, requirements.sources[0].text);
  assert.equal(result.findings[0].commentId, '10');
  assert.ok(result.limitations.some(text => text.includes('does not establish developer fault')));
});

test('changed requirements and unmatched defects are not classified as missed requirements', () => {
  const t = ticket('Category search does not return matching names anywhere in the name.');
  assert.equal(analyzeBounce(t, { ...requirements, changedAfterAcceptance: true }).reason, 'Possible implementation or test gap');
  assert.equal(analyzeBounce(t, { sources: [], changedAfterAcceptance: false, error: 'Unavailable' }).findings[0].requirement, null);
  assert.notEqual(analyzeBounce(t, { sources: [{ field: 'Description', text: 'Category search must not return matching names anywhere in the name.' }], changedAfterAcceptance: false }).reason, 'Possible missed requirement');
});

test('distinguishes explicit scope changes, ambiguity, deployment problems and UX requests within one ticket', () => {
  const result = analyzeBounce(ticket('The ticket originally called out a subset of field types; include additional field types.\nPlease clarify what should appear in the status dropdown.\nThe new build was not deployed.\nMove the button to the top of the page.'), requirements);
  assert.equal(result.reason, 'Mixed feedback — review each finding');
  assert.deepEqual(result.findings.map(f => f.cause), ['Possible scope or design change', 'Possible requirement ambiguity', 'Possible environment or deployment issue', 'UX or behavior request — scope needs review']);
});

test('old coordination, later edits, attachments and positive checks cannot establish a bounce cause', () => {
  const cases = [
    ticket('Ignored', { comments: [] }),
    ticket('Ignored', { comments: undefined, commentsError: 'Denied' }),
    ticket('[Attachment: screenshot.png]'),
    ticket('Search is working fine. Everything looks good.'),
    ticket('Ignored', { comments: [{ id: '1', createdAt: '2026-08-01T10:00:00Z', body: 'Missing search results' }] }),
    ticket('Ignored', { comments: [{ id: '1', createdAt: '2026-09-03T10:00:00Z', updatedAt: '2026-09-06T10:00:00Z', body: 'Missing search results' }] }),
  ];
  for (const t of cases) {
    const result = analyzeBounce(t, requirements);
    assert.equal(result.reason, 'Needs review');
    assert.equal(result.avoidability, 'Cannot determine');
    assert.equal(result.findings.length, 0);
  }
});

test('loads description and text requirement fields, excludes metadata and detects changes since testing', async t => {
  const calls = [];
  t.mock.method(axios, 'get', async (url, options) => {
    calls.push(url);
    if (url.endsWith('/field')) return { data: [{ id: 'description', name: 'Description' }, { id: 'customfield_1', name: 'Acceptance Criteria', schema: { type: 'string' } }, { id: 'customfield_2', name: 'Requirement origin', schema: { type: 'option' } }] };
    assert.equal(options.params.fields, 'description,customfield_1');
    return { data: { fields: { description: 'Description text', customfield_1: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Acceptance text' }] }] } } } };
  });
  const issue = { key: 'CR-1', histories: [{ created: '2026-09-03T10:00:00Z', items: [{ field: 'Acceptance Criteria' }] }] };
  const result = await fetchBounceRequirements('https://jira.example', [issue], {});
  assert.equal(calls.length, 2);
  assert.deepEqual(result.get('CR-1').sources.map(s => s.text), ['Description text', 'Acceptance text']);
  assert.equal(requirementsChangedSince(issue, '2026-09-01T10:00:00Z', result.get('CR-1')), true);
  assert.equal(requirementsChangedSince(issue, '2026-09-04T10:00:00Z', result.get('CR-1')), false);
});

test('requirement fetch failures remain explicit instead of inventing a specification', async t => {
  t.mock.method(axios, 'get', async () => { throw new Error('Denied'); });
  const result = await fetchBounceRequirements('https://jira.example', [{ key: 'CR-1' }], {});
  assert.ok(result.get('CR-1').error);
  assert.deepEqual(result.get('CR-1').sources, []);
});
