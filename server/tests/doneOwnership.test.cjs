const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findDevelopmentOwner, isHandedOverStatus } = require('../src/services/doneOwnership');

const dev = { accountId: 'dev1', displayName: 'Dana Dev' };
const dev2 = { accountId: 'dev2', displayName: 'Sam Second' };
const qa = { accountId: 'qa1', displayName: 'Quinn QA' };

const status = (created, from, to) => ({ created, items: [{ field: 'status', from: null, fromString: from, to: null, toString: to }] });
const assign = (created, from, to) => ({ created, items: [{ field: 'assignee', from: from?.accountId || null, fromString: from?.displayName || null, to: to?.accountId || null, toString: to?.displayName || null }] });
const find = (histories, extra = {}) => findDevelopmentOwner({ currentAssignee: qa, histories, from: '2026-10-01', to: '2026-10-07', ...extra });

test('credits the developer who held the ticket from In Progress until it went to Acceptance Testing', () => {
  const result = find([
    assign('2026-09-28T09:00:00Z', null, dev),
    status('2026-09-29T09:00:00Z', 'To Do', 'In Progress'),
    status('2026-10-02T09:00:00Z', 'In Progress', 'Acceptance testing'),
    assign('2026-10-02T09:00:00Z', dev, qa),            // assigned to QA at the same moment: after the hand-over
  ]);
  assert.equal(result.owner.accountId, 'dev1');
  assert.equal(result.startedAt, '2026-09-29T09:00:00.000Z');
  assert.equal(result.acceptedAt, '2026-10-02T09:00:00.000Z');
});

test('still owned by the developer when QA took the ticket later and it is now Done', () => {
  const result = find([
    status('2026-09-29T09:00:00Z', 'To Do', 'In Progress Dev'),
    status('2026-10-02T09:00:00Z', 'In Progress Dev', 'Acceptance testing'),
    assign('2026-10-02T10:00:00Z', dev, qa),
    status('2026-10-05T09:00:00Z', 'Acceptance testing', 'Done'),
  ], { currentAssignee: qa });
  assert.equal(result.owner.accountId, 'dev1');
});

test('the initial assignee comes from the first assignee change when the ticket was never reassigned before In Progress', () => {
  const result = find([
    status('2026-09-29T09:00:00Z', 'To Do', 'In Progress'),
    status('2026-10-02T09:00:00Z', 'In Progress', 'Acceptance testing'),
    assign('2026-10-03T09:00:00Z', dev, qa),
  ]);
  assert.equal(result.owner.accountId, 'dev1');
});

test('a ticket with no assignee changes belongs to its current assignee', () => {
  const result = find([
    status('2026-09-29T09:00:00Z', 'To Do', 'In Progress'),
    status('2026-10-02T09:00:00Z', 'In Progress', 'Acceptance testing'),
  ], { currentAssignee: dev });
  assert.equal(result.owner.accountId, 'dev1');
});

test('no owner when the ticket was reassigned between In Progress and Acceptance Testing', () => {
  assert.equal(find([
    assign('2026-09-28T09:00:00Z', null, dev),
    status('2026-09-29T09:00:00Z', 'To Do', 'In Progress'),
    assign('2026-09-30T09:00:00Z', dev, dev2),
    status('2026-10-02T09:00:00Z', 'In Progress', 'Acceptance testing'),
  ]), null);
});

test('assigning the ticket at the moment it is made In Progress still counts as the start holder', () => {
  const result = find([
    assign('2026-09-29T09:00:00Z', null, dev2),
    status('2026-09-29T09:00:00Z', 'To Do', 'In Progress'),
    status('2026-10-02T09:00:00Z', 'In Progress', 'Acceptance testing'),
  ]);
  assert.equal(result.owner.accountId, 'dev2');
});

test('uses the latest In Progress before the latest hand-over in the period (rework cycle)', () => {
  const result = find([
    assign('2026-09-20T09:00:00Z', null, dev),
    status('2026-09-21T09:00:00Z', 'To Do', 'In Progress'),
    status('2026-09-23T09:00:00Z', 'In Progress', 'Acceptance testing'),
    status('2026-09-24T09:00:00Z', 'Acceptance testing', 'Bounced'),
    assign('2026-09-24T10:00:00Z', dev, dev2),
    status('2026-09-25T09:00:00Z', 'Bounced', 'In Progress'),
    status('2026-10-03T09:00:00Z', 'In Progress', 'Acceptance testing'),
  ]);
  assert.equal(result.owner.accountId, 'dev2');
  assert.equal(result.acceptedAt, '2026-10-03T09:00:00.000Z');
});

test('no owner when the ticket never went to Acceptance Testing in the period, or never was In Progress', () => {
  const inProgress = status('2026-09-29T09:00:00Z', 'To Do', 'In Progress');
  assert.equal(find([inProgress, status('2026-09-30T09:00:00Z', 'In Progress', 'Acceptance testing')]), null);   // before the period
  assert.equal(find([inProgress, status('2026-10-09T09:00:00Z', 'In Progress', 'Acceptance testing')]), null);   // after the period
  assert.equal(find([status('2026-10-02T09:00:00Z', 'To Do', 'Acceptance testing')]), null);                      // never In Progress
  assert.equal(find([]), null);
});

test('no owner when the ticket was unassigned while In Progress', () => {
  assert.equal(find([
    status('2026-09-29T09:00:00Z', 'To Do', 'In Progress'),
    status('2026-10-02T09:00:00Z', 'In Progress', 'Acceptance testing'),
  ], { currentAssignee: null }), null);
});

test('only Done (not cancelled) or Acceptance Testing tickets earn development credit', () => {
  assert.equal(isHandedOverStatus('Acceptance testing', 'indeterminate'), true);
  assert.equal(isHandedOverStatus('Done', 'done'), true);
  assert.equal(isHandedOverStatus('Done', 'indeterminate'), true);   // CRQA's Done is not in the done category
  assert.equal(isHandedOverStatus('Closed', 'done'), true);
  assert.equal(isHandedOverStatus("Won't do", 'done'), false);
  assert.equal(isHandedOverStatus("Won't fix", 'done'), false);
  assert.equal(isHandedOverStatus('In Progress', 'indeterminate'), false);
  assert.equal(isHandedOverStatus('Bounced', 'indeterminate'), false);
});
