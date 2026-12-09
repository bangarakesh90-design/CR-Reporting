type GithubComment = Record<string, unknown>;

function author(comment: GithubComment) {
  const user = comment.user as { login?: string; type?: string } | null;
  return { login: String(user?.login || '').trim(), type: String(user?.type || '') };
}

export function isCopilotAuthor(login: string): boolean {
  return /^(?:github-)?copilot(?:-pull-request-reviewer)?(?:\[bot\])?$/i.test(login.trim());
}

export function summarizePrReviews(
  owner: string, issueComments: GithubComment[], reviewComments: GithubComment[], reviews: GithubComment[]
) {
  const events: Array<{ author: string; at: string; hasBody: boolean; human: boolean }> = [];
  let commentCount = 0;
  let approvalCount = 0;
  for (const [kind, comments] of [['issue', issueComments], ['inline', reviewComments], ['review', reviews]] as const) {
    const seen = new Set<string>();
    for (const comment of comments) {
      const id = String(comment.id || '');
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      if (kind === 'review' && String(comment.state || '').toLowerCase() === 'pending') continue;
      const user = author(comment);
      const copilot = isCopilotAuthor(user.login);
      const body = String(comment.body || '').trim();
      // Approvals by someone other than the PR author, whatever their text.
      if (kind === 'review' && String(comment.state || '').toUpperCase() === 'APPROVED' && user.login && user.login.toLowerCase() !== owner.toLowerCase()) approvalCount++;
      if (body && !copilot) commentCount++;
      const at = String(kind === 'review' ? comment.submitted_at || comment.created_at || '' : comment.created_at || '');
      if (!Number.isFinite(Date.parse(at))) continue;
      events.push({
        author: user.login,
        at: new Date(at).toISOString(),
        // Submitted approvals can establish review activity without adding a comment.
        hasBody: !!body || (kind === 'review' && !!comment.state),
        human: !!user.login && !copilot && user.type.toLowerCase() !== 'bot' && !/\[bot\]$/i.test(user.login),
      });
    }
  }
  const sorted = events.filter(e => e.hasBody).sort((a, b) => a.at.localeCompare(b.at));
  const ownerLogin = owner.toLowerCase();
  return {
    commentCount,
    approvalCount,
    firstHumanReviewAt: sorted.find(e => e.human && e.author.toLowerCase() !== ownerLogin)?.at || null,
    firstReviewerCommentAt: sorted.find(e => e.author && e.author.toLowerCase() !== ownerLogin)?.at || null,
    latestOwnerCommentAt: [...sorted].reverse().find(e => e.author.toLowerCase() === ownerLogin)?.at || null,
  };
}
