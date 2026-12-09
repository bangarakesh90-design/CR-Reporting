const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildReleaseBounceReport: build, validReportDate } = require('../src/services/releaseBounce');
const { addBounceComments, commentBodyText } = require('../src/services/releaseBounceComments');
const axios = require('axios').default;
const transition = (created, fromString, toString) => ({ created, items: [{ field: 'status', fromString, toString }] });
const issue = (key, histories, status = 'Done', created = '2026-07-01T00:00:00Z') => ({
  id: key, key, fields: { summary: key, created, status: { id: '1', name: status, statusCategory: { key: 'done' } } }, histories,
});
const at = date => transition(date, 'In Progress', 'Acceptance testing');
const bounce = date => transition(date, 'Acceptance testing', 'Bounced');

test('unique cohort rate counts historical bounces even if tickets are now done', () => {
  const repeated = issue('CR-1', [bounce('2026-09-05T10:00:00Z'), at('2026-09-02T10:00:00Z'), bounce('2026-09-03T10:00:00Z'), at('2026-09-04T10:00:00Z')]);
  const result = build([repeated, repeated, issue('CR-2', [at('2026-09-02T10:00:00Z')])], '2026-09-01', '2026-09-30');
  assert.equal(result.totalAcceptanceTickets, 2);
  assert.equal(result.bouncedTickets, 1);
  assert.equal(result.bounceRate, 50);
  assert.equal(result.tickets[0].bouncedAt, '2026-09-03T10:00:00.000Z');
});

test('excludes prior-range acceptance, later-range bounces and bounces before qualifying acceptance', () => {
  const result = build([
    issue('CR-1', [at('2026-08-31T10:00:00Z'), bounce('2026-09-02T10:00:00Z')]),
    issue('CR-2', [at('2026-09-02T10:00:00Z'), bounce('2026-10-01T00:00:00Z')]),
    issue('CR-3', [at('2026-08-31T10:00:00Z'), bounce('2026-09-02T10:00:00Z'), at('2026-09-03T10:00:00Z')]),
  ], '2026-09-01', '2026-09-30');
  assert.equal(result.totalAcceptanceTickets, 2);
  assert.equal(result.bouncedTickets, 0);
  assert.equal(result.bounceRate, 0);
});

test('includes both day boundaries and normalizes timestamp offsets and status casing', () => {
  const result = build([issue('CR-1', [
    transition('2026-09-01T05:30:00+05:30', 'In Progress', ' ACCEPTANCE  TESTING '),
    transition('2026-09-30T23:59:59.999Z', 'Acceptance Testing', 'BOUNCED'),
  ])], '2026-09-01', '2026-09-30');
  assert.equal(result.bounceRate, 100);
});

test('counts creation in testing, reports no denominator as unavailable, and rejects invalid ranges', () => {
  const result = build([issue('CR-1', [], 'Acceptance testing', '2026-09-02T12:00:00Z')], '2026-09-01', '2026-09-30');
  assert.equal(result.totalAcceptanceTickets, 1);
  assert.equal(result.bounceRate, 0);
  assert.equal(build([], '2026-09-01', '2026-09-30').bounceRate, null);
  assert.equal(validReportDate('2026-02-30'), false);
  assert.throws(() => build([], '2026-09-30', '2026-09-01'));
});

test('loads all comment pages and picks three newest at or before the first bounce, skipping other tickets', async t => {
  const cutoff = '2026-09-05T10:00:00Z';
  const comment = (id, created, extra = {}) => ({ id, created, author: { displayName: 'Tester' }, body: 'Issue found', ...extra });
  const pages = [
    [comment('1', '2026-08-01T10:00:00Z'), comment('2', '2026-09-03T10:00:00Z')],
    [comment('3', '2026-09-04T10:00:00Z', { updated: '2026-09-20T10:00:00Z' }), comment('4', cutoff)],
    [comment('5', '2026-09-05T10:00:00.001Z'), comment('6', 'invalid')],
  ];
  const offsets = [];
  t.mock.method(axios, 'get', async (url, config) => {
    assert.equal(url, 'https://jira.example/rest/api/3/issue/CR-1/comment');
    offsets.push(config.params.startAt);
    return { data: { total: 6, comments: pages[config.params.startAt / 2] } };
  });
  const results = await addBounceComments('https://jira.example', [{ key: 'CR-1', bouncedAt: cutoff }, { key: 'CR-2', bouncedAt: null }], {});
  assert.deepEqual(offsets, [0, 2, 4]);
  assert.deepEqual(results[0].comments.map(c => c.id), ['4', '3', '2']);
  assert.equal(results[0].comments[1].updatedAt, '2026-09-20T10:00:00.000Z');
  assert.equal(results[1].comments, undefined);
});

test('distinguishes empty comments from denied access and incomplete pages without losing tickets', async t => {
  t.mock.method(axios, 'get', async url => {
    if (url.includes('CR-1')) return { data: { total: 0, comments: [] } };
    if (url.includes('CR-2')) throw new Error('Forbidden');
    return { data: { total: 2, comments: [] } };
  });
  const results = await addBounceComments('https://jira.example', [1, 2, 3].map(n => ({ key: `CR-${n}`, bouncedAt: '2026-09-05T10:00:00Z' })), {});
  assert.equal(results.length, 3);
  assert.deepEqual(results[0].comments, []);
  assert.equal(results[0].commentsError, undefined);
  assert.ok(results[1].commentsError);
  assert.ok(results[2].commentsError);
  assert.equal(results[2].comments, undefined);
});

test('preserves readable Jira paragraphs, mentions, lists, attachments and literal markup', () => {
  const text = commentBodyText({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'mention', attrs: { text: '@Reviewer' } }, { type: 'text', text: ' <script>alert(1)</script>' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Fix validation' }] }] }] },
    { type: 'mediaSingle', content: [{ type: 'media', attrs: { alt: 'Screenshot' } }] },
  ] });
  assert.equal(text, '@Reviewer <script>alert(1)</script>\n• Fix validation\n[Attachment: Screenshot]');
  assert.equal(commentBodyText(null), '');
  assert.equal(commentBodyText(' Plain text '), 'Plain text');
});
