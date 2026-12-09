const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/utils/prMergeMetrics.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const helpers = {};
new Function('exports', compiled.outputText)(helpers);
const { calculatePrMergeMetrics: calculate, formatMergeDays, getPrCycleTimeDays, formatPrCycleTime, getPrReviewTimeDays, formatPrReviewTime, getCompletedPrCycleTimes, calculateAuthorCycleTimes, formatDurationDays, calculatePrKpis, calculateAuthorKpis, isUnreviewedMerge, isStuckPr, getPreviousRange, median, calculateLeaderboard, getCycleTimeBand, getCodeQualityPrs } = helpers;
const pr = (number, days, extra = {}) => ({
  repo: 'team/repo', prNumber: number, state: 'merged', mergedAt: '2026-09-22T12:00:00Z',
  createdAt: new Date(Date.parse('2026-09-22T12:00:00Z') - days * 86400000).toISOString(), ...extra,
});

test('calculates the requested percentiles from a known distribution', () => {
  const days = [...Array(10).fill(1), ...Array(7).fill(5), 10, 10, 20];
  assert.deepEqual(calculate(days.map((d, i) => pr(i, d)).reverse()), {
    count: 20, p50: 1, p85: 5, p95: 10,
  });
});

test('includes a PR from the loaded results that merged after the selected activity date', () => {
  const records = [pr(548, 1, { createdAt: '2026-09-28T18:00:00Z', mergedAt: '2026-09-29T06:00:00Z' })];
  assert.deepEqual(calculate(records), { count: 1, p50: 0.5, p85: 0.5, p95: 0.5 });
  assert.equal(getCompletedPrCycleTimes(records)[0].cycleTimeDays, 0.5);
});

test('excludes unmerged, malformed, negative and duplicate durations', () => {
  const records = [pr(1, 1), pr(1, 1, { repo: 'TEAM/REPO' }), pr(2, 1, { state: 'open', mergedAt: null }),
    pr(3, 1, { mergedAt: null }), pr(4, 1, { createdAt: 'invalid' }), pr(5, -1),
    pr(6, 1, { mergedAt: 'invalid' }), pr(7, 1, { state: 'closed', mergedAt: null })];
  assert.deepEqual(calculate(records), { count: 1, p50: 1, p85: 1, p95: 1 });
});

test('empty and unmerged results have no metrics instead of zero-day values', () => {
  for (const records of [[], [pr(1, 1, { mergedAt: null, state: 'open' })]]) {
    assert.deepEqual(calculate(records), { count: 0, p50: null, p85: null, p95: null });
  }
});

test('retains fractional days and rounds display thresholds upward', () => {
  const result = calculate([pr(1, 0.25)]);
  assert.equal(result.p50, 0.25);
  assert.equal(formatMergeDays(result.p50), '0.3 days');
  assert.equal(formatMergeDays(1), '1 day');
  assert.equal(formatMergeDays(0), '0 days');
});

test('chart data uses the same completed sample, ordered by merge timestamp with duplicates removed', () => {
  const a = pr(1, 1, { mergedAt: '2026-09-23T12:00:00Z' });
  const b = pr(2, 3);
  const records = [a, b, a, pr(3, 1, { mergedAt: null })];
  const series = getCompletedPrCycleTimes(records);
  assert.deepEqual(series.map(row => row.pr.prNumber), [2, 1]);
  assert.equal(series.length, calculate(records).count);
});

test('cycle time uses original creation to merge, including fractional calendar days', () => {
  const record = { createdAt: '2026-09-01T09:00:00+05:30', mergedAt: '2026-09-03T15:00:00+05:30' };
  assert.equal(getPrCycleTimeDays(record), 2.25);
  assert.equal(formatPrCycleTime(record), '2.25 days');
  assert.equal(formatPrCycleTime(pr(1, 1)), '1 day');
  assert.equal(formatPrCycleTime(pr(1, 0)), '0 days');
  assert.equal(formatPrCycleTime(pr(1, 1 / 86400)), '<0.01 days');
});

test('unmerged or invalid cycle times display a dash', () => {
  for (const record of [pr(1, 1, { mergedAt: null }), pr(2, -1), pr(3, 1, { createdAt: 'invalid' })]) {
    assert.equal(getPrCycleTimeDays(record), null);
    assert.equal(formatPrCycleTime(record), '\u2014');
  }
});

test('review duration runs from first human activity to merge, now when open, or closure', () => {
  const record = { firstHumanReviewAt: '2026-09-01T12:00:00Z', mergedAt: '2026-09-03T18:00:00Z', closedAt: null, state: 'merged' };
  const now = new Date('2026-09-05T12:00:00Z');
  assert.equal(getPrReviewTimeDays(record, now), 2.25);
  assert.equal(formatPrReviewTime(record, now), '2.25 days');
  assert.equal(getPrReviewTimeDays({ ...record, mergedAt: null, state: 'open' }, now), 4);
  assert.equal(getPrReviewTimeDays({ ...record, mergedAt: null, state: 'closed', closedAt: '2026-09-02T12:00:00Z' }, now), 1);
  assert.equal(formatPrReviewTime({ ...record, firstHumanReviewAt: null }, now), '\u2014');
  assert.equal(getPrReviewTimeDays({ ...record, firstHumanReviewAt: '2026-09-04T12:00:00Z' }, now), null);
});

test('author averages use every distinct completed PR and show only the top three longest PRs', () => {
  const records = [pr(1, 10, { raisedBy: 'Alice' }), pr(2, 4, { raisedBy: ' alice ' }), pr(3, 2, { raisedBy: 'ALICE' }), pr(4, 0, { raisedBy: 'Alice' }), pr(5, 0.5, { raisedBy: 'Bob' })];
  const rows = calculateAuthorCycleTimes([...records, { ...records[0], repo: 'TEAM/REPO' }], ['Alice', 'Bob']);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].count, 4);
  assert.equal(rows[0].averageDays, 4);
  assert.deepEqual(rows[0].longestPrs.map(row => row.pr.prNumber), [1, 2, 3]);
  assert.equal(rows[1].averageDays, 0.5);
  assert.equal(formatDurationDays(rows[1].averageDays), '0.5 days');
});

test('author cycle summary excludes unfinished and invalid durations without reporting zero-day averages', () => {
  const rows = calculateAuthorCycleTimes([pr(1, 2, { raisedBy: 'Alice', mergedAt: null }), pr(2, -1, { raisedBy: 'Alice' }), pr(3, 1, { raisedBy: 'Alice', createdAt: 'invalid' })], ['Alice', 'No PRs']);
  for (const row of rows) {
    assert.equal(row.count, 0);
    assert.equal(row.averageDays, null);
    assert.deepEqual(row.longestPrs, []);
    assert.equal(formatDurationDays(row.averageDays), '\u2014');
  }
  assert.deepEqual(calculateAuthorCycleTimes([]), []);
});

test('individual cycle summaries retain the loaded cohort and resolve ties consistently across repositories', () => {
  const records = [pr(3, 1, { raisedBy: 'Alice' }), pr(2, 1, { raisedBy: 'Alice' }), pr(1, 1, { raisedBy: 'Alice', repo: 'another/repo' })];
  const row = calculateAuthorCycleTimes(records, ['Alice'])[0];
  assert.deepEqual(row.longestPrs.map(r => r.pr.prNumber), [1, 2, 3]);
  assert.equal(row.averageDays, 1);
  assert.equal(calculateAuthorCycleTimes([pr(548, 0.5, { raisedBy: 'Alice', createdAt: '2026-09-28T18:00:00Z', mergedAt: '2026-09-29T06:00:00Z' })])[0].averageDays, 0.5);
});

const kpiPr = (n, extra = {}) => ({
  repo: 'team/repo', prNumber: n, state: 'merged', raisedBy: 'Alice',
  createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-02T00:00:00Z', mergedAt: '2026-09-03T00:00:00Z', closedAt: '2026-09-03T00:00:00Z',
  firstReviewerCommentAt: '2026-09-01T12:00:00Z', latestOwnerCommentAt: '2026-09-02T00:00:00Z', firstHumanReviewAt: '2026-09-01T12:00:00Z', commentCount: 2, approvalCount: 1, ...extra,
});

test('KPIs summarize speed, throughput and review quality', () => {
  const now = new Date('2026-09-10T00:00:00Z');
  const prs = [
    kpiPr(1), kpiPr(2, { mergedAt: '2026-09-05T00:00:00Z' }),
    kpiPr(3, { firstReviewerCommentAt: null, firstHumanReviewAt: null, latestOwnerCommentAt: null, commentCount: 0, approvalCount: 0 }),
    kpiPr(4, { state: 'closed', mergedAt: null }),
    kpiPr(5, { state: 'open', mergedAt: null, closedAt: null, firstReviewerCommentAt: null, firstHumanReviewAt: null, updatedAt: '2026-09-09T00:00:00Z' }),
  ];
  const k = calculatePrKpis([...prs, prs[0]], now);
  assert.equal(k.total, 5);
  assert.equal(k.merged, 3);
  assert.equal(k.medianCycleDays, 2);
  assert.equal(k.medianFirstReviewDays, 0.5);
  assert.equal(k.mergeRatePct, 75);
  assert.equal(k.unreviewedMerges, 1);
  assert.ok(Math.abs(k.unreviewedMergePct - 100 / 3) < 1e-9);
  assert.equal(k.backlog, 1);
  assert.equal(k.stuck, 1);
  assert.equal(k.oldestOpenDays, 9);
  assert.equal(k.reviewCoveragePct, 60);
  assert.equal(k.avgComments, 1.6);
});

test('KPIs are null, not zero, when there is no data', () => {
  const k = calculatePrKpis([]);
  assert.equal(k.medianCycleDays, null);
  assert.equal(k.mergeRatePct, null);
  assert.equal(k.unreviewedMergePct, null);
  assert.equal(k.oldestOpenDays, null);
  assert.equal(median([]), null);
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test('unreviewed and stuck detection', () => {
  assert.equal(isUnreviewedMerge(kpiPr(1)), false);
  // One or more approvals means reviewed, even with no comments at all.
  assert.equal(isUnreviewedMerge(kpiPr(1, { commentCount: 0, approvalCount: 2 })), false);
  // Comments are ignored: lots of comments but no approval is still unreviewed.
  assert.equal(isUnreviewedMerge(kpiPr(1, { commentCount: 9, approvalCount: 0 })), true);
  // Review data failed to load: unknown, not flagged.
  assert.equal(isUnreviewedMerge(kpiPr(1, { commentCount: null, approvalCount: null })), false);
  assert.equal(isUnreviewedMerge(kpiPr(1, { state: 'open', mergedAt: null, firstReviewerCommentAt: null })), false);
  const now = new Date('2026-09-10T00:00:00Z');
  const open = kpiPr(1, { state: 'open', mergedAt: null });
  assert.equal(isStuckPr(open, now), true);
  assert.equal(isStuckPr({ ...open, updatedAt: '2026-09-09T00:00:00Z' }, now), false);
  assert.equal(isStuckPr({ ...open, state: 'draft' }, now), false);
});

test('author KPIs group case-insensitively; previous range has equal length', () => {
  const map = calculateAuthorKpis([kpiPr(1), kpiPr(2, { raisedBy: ' alice ', approvalCount: 0 }), kpiPr(3, { raisedBy: 'Bob' })]);
  assert.equal(map.get('alice').total, 2);
  assert.equal(map.get('alice').unreviewedMerges, 1);
  assert.equal(map.get('bob').reviewsReceived, 1);
  assert.deepEqual(getPreviousRange('2026-09-08', '2026-09-14'), { from: '2026-09-01', to: '2026-09-07' });
  assert.deepEqual(getPreviousRange('2026-09-14', '2026-09-14'), { from: '2026-09-13', to: '2026-09-13' });
  assert.equal(getPreviousRange('2026-09-14', '2026-09-01'), null);
});

test('leaderboard ranks by median cycle time first; merged and raised counts only break ties; capped at the limit', () => {
  const mk = (n, who, days, extra = {}) => kpiPr(n, { raisedBy: who, mergedAt: new Date(Date.parse('2026-09-01T00:00:00Z') + days * 86400000).toISOString(), ...extra });
  const prs = [mk(1, 'Slow', 5), mk(2, 'Slow', 5), mk(3, 'Fast', 1), mk(4, 'Fast', 1), mk(5, 'Many', 1, { state: 'open', mergedAt: null }), mk(6, 'Many', 9), mk(7, 'Solo', 1)];
  const board = calculateLeaderboard(prs, 10);
  // Fast and Solo tie on 1 day (Fast has more merged PRs); Slow is 5 days; Many has the worst cycle time (9 days).
  assert.deepEqual(board.map(r => r.author), ['Fast', 'Solo', 'Slow', 'Many']);
  assert.deepEqual(board.map(r => r.rank), [1, 2, 3, 4]);
  assert.equal(board[3].raised, 2);
  assert.equal(calculateLeaderboard(prs, 2).length, 2);
});

test('cycle time bands: <=3 green, 3-5 yellow, >5 red, unmeasurable none', () => {
  assert.equal(getCycleTimeBand(0), 'fast');
  assert.equal(getCycleTimeBand(3), 'fast');
  assert.equal(getCycleTimeBand(3.01), 'medium');
  assert.equal(getCycleTimeBand(5), 'medium');
  assert.equal(getCycleTimeBand(5.01), 'slow');
  assert.equal(getCycleTimeBand(null), null);
});

test('code quality list needs strictly more than the commit AND comment thresholds, most commented first', () => {
  const pr = (n, commits, commentCount) => ({ prNumber: n, commits, commentCount });
  const flagged = getCodeQualityPrs([
    pr(1, 6, 11), pr(2, 5, 50), pr(3, 40, 10), pr(4, 6, 30), pr(5, null, 99), pr(6, 12, null), pr(7, 9, 11),
  ]);
  // #2 (5 commits) and #3 (10 comments) are exactly on the threshold, #5/#6 have unknown counts.
  assert.deepEqual(flagged.map(p => p.prNumber), [4, 7, 1]);
  assert.deepEqual(getCodeQualityPrs([pr(1, 3, 4)], 2, 3).map(p => p.prNumber), [1]);
  assert.deepEqual(getCodeQualityPrs([]), []);
});

test('leaderboard: a prolific author with a bad cycle time does not beat a faster author, and unmerged-only authors rank last', () => {
  const mk = (n, who, days) => kpiPr(n, { raisedBy: who, mergedAt: new Date(Date.parse('2026-09-01T00:00:00Z') + days * 86400000).toISOString() });
  const volume = Array.from({ length: 10 }, (_, i) => mk(100 + i, 'Volume', 12));
  const prs = [...volume, mk(1, 'Quick', 0.5), mk(2, 'Quick', 0.5), kpiPr(3, { raisedBy: 'NoMerge', state: 'open', mergedAt: null })];
  const board = calculateLeaderboard(prs);
  assert.deepEqual(board.map(r => r.author), ['Quick', 'Volume', 'NoMerge']);
  assert.equal(board[2].medianCycleDays, null);
});
