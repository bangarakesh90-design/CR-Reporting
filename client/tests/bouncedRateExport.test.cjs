const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/utils/bouncedRateExport.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const helpers = {};
new Function('exports', compiled.outputText)(helpers);
const report = {
  release: { name: 'Phase 1', projectKey: 'CR' }, from: '2026-09-01', to: '2026-09-30', asOf: '2026-09-30T10:00:00Z',
  totalAcceptanceTickets: 2, bouncedTickets: 1, bounceRate: 50,
  tickets: [{ key: 'CR-1', summary: 'Validation', status: 'Done', acceptedAt: '2026-09-02T10:00:00Z', bouncedAt: '2026-09-03T10:00:00Z',
    comments: [{ id: '1', author: 'Reviewer', createdAt: '2026-09-03T09:00:00Z', updatedAt: '2026-09-04T10:00:00Z', body: 'Line 1\nLine 2' }] },
  { key: 'CR-2', summary: 'Other ticket', status: 'Acceptance testing', acceptedAt: '2026-09-02T10:00:00Z', bouncedAt: null }],
};

test('standalone export includes applied range, all tickets, metrics and full comments with author and edits', () => {
  const html = helpers.buildBouncedRateHtml(report);
  for (const text of ['<!doctype html>', 'Phase 1', '2026-09-01 to 2026-09-30', '50%', 'CR-1', 'CR-2', 'Reviewer', 'Line 1\nLine 2', 'Edited 2026-09-04', 'first qualifying bounce']) assert.ok(html.includes(text), text);
  assert.equal((html.match(/Comments before bounce —/g) || []).length, 1);
  assert.ok(!html.includes('<script'));
});

test('escapes all Jira text including closing tags and script payloads', () => {
  const unsafe = '</td><script>alert("x")</script><img src=x onerror=alert(1)>&\'';
  const html = helpers.buildBouncedRateHtml({ ...report, release: { name: unsafe, projectKey: unsafe }, tickets: [{ ...report.tickets[0], key: unsafe, summary: unsafe, status: unsafe, comments: [{ ...report.tickets[0].comments[0], author: unsafe, body: unsafe }] }] });
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;x&quot;)'));
  assert.ok(html.includes('&amp;&#39;'));
});

test('export distinguishes unavailable and empty comments and a missing denominator', () => {
  const ticket = report.tickets[0];
  assert.ok(helpers.buildBouncedRateHtml({ ...report, tickets: [{ ...ticket, comments: [] }] }).includes('No comments available at or before this bounce.'));
  assert.ok(helpers.buildBouncedRateHtml({ ...report, tickets: [{ ...ticket, comments: undefined, commentsError: 'Failed' }] }).includes('Comments could not be loaded'));
  const empty = helpers.buildBouncedRateHtml({ ...report, tickets: [], totalAcceptanceTickets: 0, bouncedTickets: 0, bounceRate: null });
  assert.ok(empty.includes('cannot be calculated'));
  assert.ok(empty.includes('No tickets to display'));
  assert.ok(empty.includes('<strong class="rate">—</strong>'));
});

test('export includes complete per-ticket analysis and escapes requirement and finding text', () => {
  const payload = '<img src=x onerror=alert(1)>';
  const html = helpers.buildBouncedRateHtml({ ...report, tickets: [{ ...report.tickets[0],
    requirements: { sources: [{ field: 'Description', text: payload }], changedAfterAcceptance: false },
    analysis: { method: 'Local preliminary assessment', reason: 'Possible missed requirement', avoidability: 'Potentially avoidable', summary: payload,
      findings: [{ cause: 'Possible missed requirement', missing: payload, prevention: 'Add a regression check', commentId: '1', feedback: payload, requirement: { field: 'Description', excerpt: payload } }], limitations: ['Original specification not reconstructed'] },
  }] });
  for (const text of ['Feedback analysis', 'Local preliminary assessment', 'Could it have been avoided?', 'Reported gap / requested change:', 'Requirement comparison:', 'Add a regression check', 'Original specification not reconstructed', 'Description (current)']) assert.ok(html.includes(text), text);
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
});
