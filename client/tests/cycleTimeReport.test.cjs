const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const load = file => {
  const out = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/utils', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  new Function('exports', 'require', out)(exports, name => (name === './prMergeMetrics' ? load('prMergeMetrics.ts') : {}));
  return exports;
};
const { buildCycleTimeReport, collectCycleTickets } = load('cycleTimeReport.ts');

const NOW = new Date('2026-10-15T12:00:00Z');
const daysAgo = n => new Date(NOW.getTime() - n * 86400000).toISOString();
const item = (key, assignee, extra = {}) => ({
  id: key, key, summary: key, issueType: 'Story', status: 'In Progress', assignee, priority: 'Medium',
  createdDate: daysAgo(30), resolutionDate: null, inProgressDate: daysAgo(2), ...extra,
});
const done = (key, assignee, startAgo, endAgo) => item(key, assignee, { status: 'Done', inProgressDate: daysAgo(startAgo), resolutionDate: daysAgo(endAgo) });

test('measures In Progress to resolution, or to now while open, and skips unmeasurable tickets', () => {
  const tickets = collectCycleTickets([
    item('A-1', 'Ann'),                                              // open, 2d
    done('A-2', 'Ann', 10, 4),                                       // done, 6d
    item('A-3', 'Ann', { inProgressDate: null }),                    // never started
    item('A-4', 'Ann', { status: 'To Do' }),                         // not started
    item('A-5', 'Ann', { status: "Won't Fix", resolutionDate: daysAgo(1) }), // cancelled, even though resolved
    item('A-7', 'Ann', { status: 'Blocked' }),                       // other statuses are ignored
    item('A-8', 'Ann', { status: 'Acceptance Testing' }),
    item('A-9', 'Ann', { status: 'Code Review', inProgressDate: daysAgo(4) }), // in review counts
    item('A-6', 'Ann', { status: 'Done', resolutionDate: null }),    // done but unmeasurable
    item('A-1', 'Ann'),                                              // duplicate
  ], NOW);
  assert.deepEqual(tickets.map(t => [t.item.key, Math.round(t.days * 10) / 10, t.ongoing]), [['A-1', 2, true], ['A-2', 6, false], ['A-9', 4, true]]);
});

test('ranks the worst assignee first and quantifies how bad with days over the limit', () => {
  const report = buildCycleTimeReport([
    done('B-1', 'Bob', 12, 2), done('B-2', 'Bob', 9, 1),            // 10d, 8d -> 5 + 3 = 8 days over
    done('C-1', 'Cara', 4, 2), done('C-2', 'Cara', 3, 1),            // 2d, 2d -> good
    done('D-1', 'Dan', 8, 3), done('D-2', 'Dan', 5, 1),              // 5d, 4d -> watch (avg 4.5)
  ], 'all', NOW);
  assert.deepEqual(report.rows.map(r => [r.assignee, r.level]), [['Bob', 'poor'], ['Dan', 'watch'], ['Cara', 'good']]);
  const bob = report.rows[0];
  assert.equal(bob.avgDays, 9);
  assert.equal(bob.maxDays, 10);
  assert.equal(bob.slow, 2);
  assert.equal(bob.excessDays, 8);
  assert.equal(bob.slowPct, 100);
  assert.equal(report.summary.worst.assignee, 'Bob');
  assert.equal(report.summary.slowTickets, 2);
  assert.equal(report.slowestTickets[0].item.key, 'B-1');
});

test('scope filters open vs completed tickets and an all-good team has no worst offender', () => {
  const items = [item('E-1', 'Eve', { inProgressDate: daysAgo(9) }), done('E-2', 'Eve', 3, 1)];
  assert.equal(buildCycleTimeReport(items, 'ongoing', NOW).summary.tickets, 1);
  assert.equal(buildCycleTimeReport(items, 'completed', NOW).rows[0].level, 'good');
  assert.equal(buildCycleTimeReport(items, 'completed', NOW).summary.worst, null);
  assert.equal(buildCycleTimeReport([], 'all', NOW).summary.avgDays, null);
});

test('period filter limits completed tickets by resolution date but always keeps open ones', () => {
  const items = [item('F-1', 'Fay', { inProgressDate: daysAgo(8) }), done('F-2', 'Fay', 40, 35), done('F-3', 'Fay', 6, 2)];
  assert.equal(buildCycleTimeReport(items, 'all', NOW, null).summary.tickets, 3);
  assert.deepEqual(buildCycleTimeReport(items, 'all', NOW, 30).rows[0].tickets.map(t => t.item.key).sort(), ['F-1', 'F-3']);
  assert.equal(buildCycleTimeReport(items, 'completed', NOW, 30).summary.tickets, 1);
});

test('selected statuses decide what is measured; non-active statuses with a resolution date stop at it, others run to now', () => {
  const items = [
    item('G-1', 'Gus', { status: 'Blocked', inProgressDate: daysAgo(7) }),                                            // open, runs to now
    item('G-2', 'Gus', { status: "Won't Fix", inProgressDate: daysAgo(9), resolutionDate: daysAgo(4) }),             // stops at resolution: 5d
    item('G-3', 'Gus', { status: 'In Progress', inProgressDate: daysAgo(3) }),
    done('G-4', 'Gus', 6, 2),
  ];
  const keys = report => report.rows[0].tickets.map(t => [t.item.key, Math.round(t.days), t.ongoing]).sort();
  assert.deepEqual(keys(buildCycleTimeReport(items, 'all', NOW, null, null)), [['G-3', 3, true], ['G-4', 4, false]]);
  assert.deepEqual(keys(buildCycleTimeReport(items, 'all', NOW, null, new Set(['blocked', "won't fix"]))), [['G-1', 7, true], ['G-2', 5, false]]);
  assert.equal(buildCycleTimeReport(items, 'all', NOW, null, new Set()).summary.tickets, 0);
});
