const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarizePrReviews, isCopilotAuthor } = require('../src/services/prReviewMetrics');
const comment = (id, login, at, body = 'Comment', extra = {}) => ({ id, user: { login, type: 'User' }, created_at: at, body, ...extra });

test('counts conversation, inline and review text, excluding Copilot and duplicate records', () => {
  const owner = comment(1, 'author', '2026-09-01T10:00:00Z');
  const result = summarizePrReviews('author', [owner, owner, comment(2, 'Copilot', '2026-09-01T11:00:00Z')], [
    comment(1, 'reviewer', '2026-09-02T10:00:00Z'),
    comment(3, 'copilot-pull-request-reviewer[bot]', '2026-09-01T12:00:00Z'),
    comment(4, 'automation[bot]', '2026-09-01T12:00:00Z'),
  ], [
    comment(1, 'reviewer', '', 'Summary', { submitted_at: '2026-09-02T11:00:00Z', state: 'COMMENTED' }),
    comment(2, 'reviewer', '', '', { submitted_at: '2026-09-02T12:00:00Z', state: 'APPROVED' }),
    comment(3, 'reviewer', '', 'Unpublished', { state: 'PENDING' }),
    comment(4, 'github-copilot[bot]', '', 'Summary', { submitted_at: '2026-09-01T11:00:00Z', state: 'COMMENTED' }),
  ]);
  assert.equal(result.commentCount, 4);
  assert.equal(result.firstHumanReviewAt, '2026-09-02T10:00:00.000Z');
  assert.equal(result.latestOwnerCommentAt, '2026-09-01T10:00:00.000Z');
});

test('textless human approvals start review but do not count as comments', () => {
  const result = summarizePrReviews('author', [], [], [comment(1, 'reviewer', '', '', {
    state: 'APPROVED', submitted_at: '2026-09-02T11:00:00+05:30',
  })]);
  assert.equal(result.commentCount, 0);
  assert.equal(result.firstHumanReviewAt, '2026-09-02T05:30:00.000Z');
});

test('empty, owner-only or bot-only discussions do not invent a human review start', () => {
  for (const records of [[], [comment(1, 'author', '2026-09-01T10:00:00Z')], [comment(1, 'robot', '2026-09-01T10:00:00Z', 'Text', { user: { login: 'robot', type: 'Bot' } })]]) {
    assert.equal(summarizePrReviews('author', records, [], []).firstHumanReviewAt, null);
  }
});

test('matches Copilot identities case-insensitively without matching unrelated people', () => {
  for (const login of ['Copilot', 'copilot[bot]', 'github-copilot', 'github-copilot[bot]', 'Copilot-Pull-Request-Reviewer[bot]']) assert.ok(isCopilotAuthor(login));
  for (const login of ['alice', 'alice-copilot', 'copilot-fan', 'dependabot[bot]']) assert.equal(isCopilotAuthor(login), false);
});

test('counts approvals by someone other than the author, ignoring comments and other review states', () => {
  const review = (id, login, state) => comment(id, login, '', 'Looks fine', { state, submitted_at: '2026-09-02T11:00:00Z' });
  const result = summarizePrReviews('author', [comment(9, 'reviewer', '2026-09-02T10:00:00Z', 'a comment')], [], [
    review(1, 'reviewer', 'APPROVED'), review(2, 'second', 'approved'), review(3, 'author', 'APPROVED'),
    review(4, 'third', 'COMMENTED'), review(5, 'fourth', 'CHANGES_REQUESTED'),
  ]);
  assert.equal(result.approvalCount, 2);
  assert.equal(summarizePrReviews('author', [comment(1, 'reviewer', '2026-09-02T10:00:00Z', 'only a comment')], [], []).approvalCount, 0);
});
