// Plain-language explanations for every widget on the PR Data page, written for non-technical readers.
// "PR" (pull request) is explained once, in the list description, and avoided elsewhere where possible.

export interface InfoText {
  label: string;
  meaning: string;
  action?: string;
  notes?: string[];
}

export const PR_INFO: Record<string, InfoText> = {
  keyMetrics: {
    label: 'Key metrics',
    meaning: 'The headline numbers for the dates and author you picked. Each box answers one question about how fast and how safely the team delivers.',
    notes: ['The small arrow compares with the previous period of the same length. Green means better, red means worse.', 'Boxes with a coloured top edge need attention. Click a box that is highlighted to see exactly which work it counts.'],
  },
  merged: {
    label: 'PRs Merged',
    meaning: 'How many pieces of work the team finished and added to the product in this period.',
    action: 'A sudden drop can mean people are blocked or work is piling up in review. A steady rise means more is being delivered.',
  },
  cycle: {
    label: 'Median Cycle Time',
    meaning: 'The typical time a piece of work takes from being opened to being finished. Half of the work is faster than this, half is slower.',
    notes: ['Green is 3 days or less, yellow is 3 to 5 days, red is more than 5 days.'],
    action: 'If it is high, work is waiting somewhere. Look at review delays and very large changes first.',
  },
  'first-review': {
    label: 'Time to First Review',
    meaning: 'How long finished work waits before anyone looks at it. Waiting time is idle time.',
    notes: ['"p85" means 85 out of 100 pieces of work were looked at within that time.'],
    action: 'If it is long, reviewers are overloaded or nobody knows it is their turn. Agree a simple rule, for example "first review within one working day".',
  },
  'merge-rate': {
    label: 'Merge Rate',
    meaning: 'Of all the work that ended in this period, the share that was completed and added to the product rather than abandoned.',
    action: 'A low rate means effort was thrown away. Ask why work was started and then dropped, such as unclear requirements or changing priorities.',
  },
  unreviewed: {
    label: 'Unreviewed Merge %',
    meaning: 'The share of finished work that went into the product without anyone approving it. Nobody else checked it.',
    notes: ['Yellow from 10%, red from 25%.'],
    action: 'This is a quality and risk signal and should be close to 0%. Ask the team to require at least one approval before work is merged.',
  },
  'review-duration': {
    label: 'Review Duration',
    meaning: 'How long finished work spends in review, counted from the first reviewer comment until it is merged.',
    action: 'Long reviews usually mean a lot of back-and-forth about unclear or very large changes. Encourage smaller changes and clearer descriptions.',
  },
  response: {
    label: 'Author Response',
    meaning: 'How quickly the person who wrote the work replies after a reviewer first comments.',
    action: 'Slow replies keep work stuck. Who waits for whom is a team habit that can be agreed and fixed.',
  },
  coverage: {
    label: 'Review Coverage',
    meaning: 'The share of all work that was looked at by at least one person. Automatic reviewers such as Copilot do not count.',
    action: 'Aim for 100%. Anything lower means some work was never seen by a person.',
  },
  comments: {
    label: 'Avg Comments / PR',
    meaning: 'The average number of review comments on each piece of work, not counting Copilot.',
    action: 'Very low can mean work is approved without a real look. Very high can mean unclear requirements or complicated code. Use the Code Quality button to see the extreme cases.',
  },
  backlog: {
    label: 'Open Backlog',
    meaning: 'Work that is still open or in draft right now, and how old the oldest item is.',
    action: 'A growing pile, or one very old item, means work is not getting finished. Decide to finish it, hand it over or close it.',
  },
  stuck: {
    label: 'Stuck PRs',
    meaning: 'Open work that nobody has reviewed, or that has had no activity, for more than 3 days.',
    action: 'These are the first items to chase. Ask for a review or remove whatever is blocking the author.',
  },
  timeToMerge: {
    label: 'Time to merge',
    meaning: 'How long it takes for work to go from opened to added to the product. The three numbers show what most work looks like.',
    notes: [
      'p50: half of all work is merged within this time (the typical case).',
      'p85: 85 out of 100 are merged within this time.',
      'p95: 95 out of 100 are merged within this time. The gap between p50 and p95 shows how unpredictable delivery is.',
      'The coloured bar groups merged work: green is 3 days or less, yellow is 3 to 5 days, red is more than 5 days.',
    ],
    action: 'If p95 is far bigger than p50, a few items get stuck for a long time. Look at those instead of the average.',
  },
  leaderboard: {
    label: 'Leaderboard',
    meaning: 'Ranks people by how quickly their work gets merged (the typical time, lower is better). The number of merged and raised items only decides ties.',
    notes: ['Gold, silver and bronze mark the top three. It covers everyone in the date range, whatever the Author filter says.', 'Someone with only one or two items can rank high by luck, so read the "Merged / Raised" bar too.'],
    action: 'Use it to learn from the fastest, not to blame the slowest. Ask the leaders what they do differently, such as small changes and quick replies.',
  },
  authorCycle: {
    label: 'Average Cycle Time by Author',
    meaning: 'For each person: how many items they merged, the average time those took, and their three slowest items.',
    notes: ['The extra columns show how many items they raised, how fast the first review came, how many items were reviewed, and how many were merged with no approval.'],
    action: 'Spot who has the most work waiting, then look at their slowest items together to find the cause, such as waiting for review or an oversized change.',
  },
  codeQuality: {
    label: 'Code Quality',
    meaning: 'Lists work that needed many versions (commits) and drew many review comments. By default that is more than 5 commits and more than 10 comments. That much back-and-forth often points to unclear requirements, rework, or code that was hard to review.',
    notes: ['"Comments / commit" high means a lot of discussion per change. Very many commits with few comments is usually a long-running branch, not a quality problem.', 'You can change the two limits above the table.'],
    action: 'Open the biggest ones and ask why: was the task unclear, too large, or did the review find real problems? Repeated patterns point to a training or process fix.',
  },
  prList: {
    label: 'Pull Request List',
    meaning: 'Every pull request raised in the date range. A pull request is a proposed change to the product that other people review before it is merged.',
    notes: [
      'Row colour shows how long a merged request took: green is 3 days or less, yellow is 3 to 5 days, red is more than 5 days. No colour means it is not merged yet.',
      '"Unreviewed" means it was merged with no approval. "Stuck" means it is open and has had no review or activity for more than 3 days.',
      'The First Reviewer Comment date turns red when the first review came more than one day after the request was opened.',
    ],
    action: 'Start with the red rows and with the Stuck and Unreviewed labels.',
  },
};
