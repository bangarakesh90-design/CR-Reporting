const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { buildReleaseBurndown, fetchReleaseData, fetchReleaseDataSafely } = require('../src/services/releaseBurndown');

const status = (id, name, category = 'indeterminate') => ({ id, name, statusCategory: { key: category } });
const change = (created, from, fromString, to, toString) => ({ created, items: [{ field: 'status', from, fromString, to, toString }] });
const issue = (key, histories, current = status('3', 'In Progress'), created = '2026-07-01T08:00:00Z') => ({
  id: key, key, fields: { summary: key, created, status: current }, histories,
});
const build = (issues, now = '2026-07-12T12:00:00Z') => buildReleaseBurndown('release', 'Cloudasset Phase 1', issues, new Set(['done', 'wont']), new Date(now));

test('starts at earliest development transition, not selection or latest restart; reopens add remaining work', () => {
  const release = build([issue('CR-1', [
    change('2026-07-11T08:00:00Z', 'done', 'Done', '3', 'In Progress'),
    change('2026-07-02T08:00:00Z', 'todo', 'To Do', 'ready', 'Selected for Development'),
    change('2026-07-08T08:00:00Z', 'ready', 'Selected for Development', '3', 'In Progress'),
    change('2026-07-10T08:00:00Z', '3', 'In Progress', 'done', 'Done'),
  ])]);
  assert.equal(release.startDate, '2026-07-08');
  assert.equal(release.firstTicketKey, 'CR-1');
  assert.equal(release.points.find(p => p.date === '2026-07-10').actual, 0);
  assert.equal(release.points.find(p => p.date === '2026-07-11').actual, 1);
  assert.equal(release.points.find(p => p.date === '2026-07-13').actual, null);
  assert.equal(release.points.at(-1).date, '2026-09-30');
  assert.equal(release.points.at(-1).ideal, 0);
});

test('handles created-in-development tickets, custom Done statuses and UTC boundaries', () => {
  const release = build([issue('CR-2', [
    change('2026-07-10T00:30:00+05:30', '3', 'In Progress', 'wont', 'Cancelled'),
  ], status('wont', 'Cancelled', 'done'), '2026-07-08T00:30:00+05:30')]);
  assert.equal(release.startDate, '2026-07-07');
  assert.equal(release.points.find(p => p.date === '2026-07-08').actual, 1);
  assert.equal(release.points.find(p => p.date === '2026-07-09').actual, 0);
  assert.equal(release.completedTickets, 1);
});

test('does not invent a development date for unstarted or empty releases', () => {
  for (const issues of [[], [issue('CR-3', [], status('ready', 'Selected for Development', 'new'))]]) {
    const release = build(issues);
    assert.equal(release.startDate, null);
    assert.deepEqual(release.points, []);
  }
});

test('keeps fixed current scope and never projects later completions back onto the deadline', () => {
  const release = build([
    issue('CR-1', [], status('3', 'In Progress'), '2026-07-08T08:00:00Z'),
    issue('CR-2', [change('2026-10-02T08:00:00Z', 'todo', 'To Do', 'done', 'Done')], status('done', 'Done', 'done'), '2026-08-01T08:00:00Z'),
  ], '2026-10-03T12:00:00Z');
  assert.equal(release.points[0].actual, 2);
  assert.equal(release.points.at(-1).actual, 2);
  assert.equal(release.remainingTickets, 1);
});

test('same-day and after-deadline starts produce finite values or an empty chart', () => {
  const sameDay = build([issue('CR-1', [], status('3', 'In Progress'), '2026-09-30T08:00:00Z')], '2026-09-30T12:00:00Z');
  assert.deepEqual(sameDay.points, [{ date: '2026-09-30', ideal: 0, actual: 1 }]);
  const late = build([issue('CR-2', [], status('3', 'In Progress'), '2026-10-01T08:00:00Z')], '2026-10-01T12:00:00Z');
  assert.deepEqual(late.points, []);
});

test('fetches every search and changelog page even when Jira returns a short page', async t => {
  const searchCalls = [];
  const historyCalls = [];
  t.mock.method(axios, 'post', async (url, body) => {
    searchCalls.push(body);
    return { data: body.nextPageToken
      ? { issues: [issue('CR-2', [], status('todo', 'To Do', 'new'))] }
      : { issues: [issue('CR-1', [])], nextPageToken: 'next' } };
  });
  t.mock.method(axios, 'get', async (url, config) => {
    if (url.endsWith('/versions')) return { data: [{ id: '28005', name: 'Cloudasset Phase 1' }, { id: '1', name: 'Cloudasset MVP' }] };
    if (url.endsWith('/statuses')) return { data: [{ statuses: [status('done', 'Done', 'done')] }] };
    historyCalls.push(config.params.startAt);
    return { data: config.params.startAt === 0
      ? { values: [change('2026-07-08T08:00:00Z', 'todo', 'To Do', '3', 'In Progress')], total: 2, isLast: false }
      : { values: [change('2026-07-09T08:00:00Z', '3', 'In Progress', 'todo', 'To Do')], total: 2, isLast: true } };
  });
  const result = await fetchReleaseData('https://jira.example', 'CR', {});
  assert.equal(result.releaseTickets.length, 2);
  assert.equal(result.releaseBurndowns[0].startDate, '2026-07-08');
  assert.equal(searchCalls.length, 2);
  assert.equal(searchCalls[1].nextPageToken, 'next');
  assert.deepEqual(historyCalls.sort(), [0, 0, 1, 1]);
});

test('reports Jira failures as an error instead of a zero-ticket chart', async t => {
  t.mock.method(axios, 'get', async () => { throw new Error('Unavailable'); });
  const result = await fetchReleaseDataSafely('https://jira.example', 'CR', {});
  assert.match(result.releaseError, /could not be loaded/);
  assert.deepEqual(result.releaseBurndowns, []);
});

test('a chosen start and end date reshape the chart; the ideal line starts from what is left on the start date', () => {
  const issues = [
    issue('CR-10', [change('2026-07-02T08:00:00Z', '3', 'In Progress', 'done', 'Done')]),
    issue('CR-11', [], status('3', 'In Progress')),
    issue('CR-12', [], status('3', 'In Progress')),
  ];
  const now = '2026-07-12T12:00:00Z';
  const dflt = build(issues, now);
  assert.equal(dflt.custom, false);
  assert.equal(dflt.endDate, '2026-09-30');
  assert.equal(dflt.points[0].ideal, 3);

  const custom = buildReleaseBurndown('release', 'Cloudasset Phase 1', issues, new Set(['done']), new Date(now), { startDate: '2026-07-05', endDate: '2026-07-15' });
  assert.equal(custom.custom, true);
  assert.equal(custom.startDate, '2026-07-05');
  assert.equal(custom.endDate, '2026-07-15');
  assert.equal(custom.points.length, 11);
  assert.equal(custom.points[0].actual, 2);   // CR-10 was done on 2 July
  assert.equal(custom.points[0].ideal, 2);    // baseline is what is left on the start date
  assert.equal(custom.points.at(-1).ideal, 0);
  assert.equal(custom.points.at(-1).actual, null); // future days have no actual
  assert.equal(custom.defaultStartDate, dflt.startDate);

  // A start in the future still draws the ideal line from the full scope, with no actuals yet.
  const future = buildReleaseBurndown('release', 'Cloudasset Phase 1', issues, new Set(['done']), new Date(now), { startDate: '2026-07-20', endDate: '2026-07-25' });
  assert.equal(future.points[0].ideal, 3);
  assert.ok(future.points.every(p => p.actual === null));
});
