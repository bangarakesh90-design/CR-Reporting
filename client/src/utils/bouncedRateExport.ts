import type { ReleaseBounceReport } from '../api';

export const bounceCommentNote = 'Last three available comments at or before the first qualifying bounce, newest first. Comment text reflects its current version in Jira; later edits are marked.';
export const bounceCommentEmpty = 'No comments available at or before this bounce.';
const escapeHtml = (value: string | number) => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));
const time = (value: string) => escapeHtml(new Date(value).toISOString().replace('T', ' ').replace('.000Z', ' UTC').replace('Z', ' UTC'));

function analysisHtml(ticket: ReleaseBounceReport['tickets'][number]): string {
  const analysis = ticket.analysis;
  if (!analysis) return '<section class="analysis"><h3>Feedback analysis</h3><p>Analysis unavailable. Reopen the report and click GO to reload.</p></section>';
  return `<section class="analysis"><h3>Feedback analysis</h3><p class="muted">${escapeHtml(analysis.method)} · Review before drawing conclusions</p>
<p><strong>Possible reason:</strong> ${escapeHtml(analysis.reason)}</p><p><strong>Could it have been avoided?</strong> ${escapeHtml(analysis.avoidability)}</p><p>${escapeHtml(analysis.summary)}</p>
${analysis.findings.length ? `<h4>What was missing and how to prevent it</h4><ol>${analysis.findings.map(finding => `<li><p><strong>${escapeHtml(finding.cause)}</strong></p><p><strong>Reported gap / requested change:</strong> ${escapeHtml(finding.missing)}</p><p><strong>Requirement comparison:</strong> ${finding.requirement ? `${escapeHtml(finding.requirement.field)}: “${escapeHtml(finding.requirement.excerpt)}”` : 'No sufficiently close wording was found in the loaded requirements. This does not prove the behavior was out of scope.'}</p><p><strong>Prevention:</strong> ${escapeHtml(finding.prevention)}</p><p class="muted">Evidence: comment ${escapeHtml(finding.commentId)}, shown below.</p></li>`).join('')}</ol>` : ''}
<h4>Assessment limits</h4><ul>${analysis.limitations.map(limit => `<li>${escapeHtml(limit)}</li>`).join('')}</ul>
${ticket.requirements?.sources.map(source => `<h4>${escapeHtml(source.field)} (current)</h4><div class="requirement-body">${escapeHtml(source.text)}</div>`).join('') || ''}</section>`;
}

export function buildBouncedRateHtml(report: ReleaseBounceReport): string {
  const tickets = report.tickets.map(ticket => {
    const comments = !ticket.bouncedAt ? '' : `<tr><td colspan="4" class="comments">${analysisHtml(ticket)}<h3>Comments before bounce — ${escapeHtml(ticket.key)}</h3>${
      ticket.commentsError || !ticket.comments ? '<p class="error">Comments could not be loaded from Jira. Reopen the report and click GO to retry.</p>' :
        ticket.comments.length ? ticket.comments.map(comment => `<article><p><strong>${escapeHtml(comment.author)}</strong> · ${time(comment.createdAt)}${comment.updatedAt ? ` · Edited ${time(comment.updatedAt)}` : ''}</p><div class="comment-body">${escapeHtml(comment.body)}</div></article>`).join('') : `<p>${bounceCommentEmpty}</p>`
    }</td></tr>`;
    return `<tr class="${ticket.bouncedAt ? 'bounced' : ''}"><td><strong>${escapeHtml(ticket.key)}</strong><div>${escapeHtml(ticket.summary)}</div></td><td>${time(ticket.acceptedAt)}</td><td>${ticket.bouncedAt ? time(ticket.bouncedAt) : 'Not bounced in range'}</td><td>${escapeHtml(ticket.status)}</td></tr>${comments}`;
  }).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bounced Rate — ${escapeHtml(report.release.name)}</title>
<style>
.analysis{padding:16px;border:1px solid #ddd;background:white;margin-bottom:16px}.analysis li{margin-bottom:12px}.analysis h4{margin-bottom:8px}.requirement-body{white-space:pre-wrap;overflow-wrap:anywhere}
body{font:14px/1.5 system-ui,sans-serif;color:#161616;background:#fff;margin:0;padding:32px}main{max-width:1100px;margin:auto}h1{margin:0}h2{font-size:18px}h3{font-size:14px;margin:0 0 12px}.muted{color:#525252}.summary{display:flex;flex-wrap:wrap;gap:16px;margin:24px 0}.metric{flex:1;min-width:170px;padding:18px;background:#f4f4f4;border:1px solid #ddd}.metric strong{display:block;font-size:32px}.rate{color:#0f62fe}.error{color:#a2191f}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{text-align:left;vertical-align:top;border:1px solid #ddd;padding:12px;overflow-wrap:anywhere}th{background:#eee}th:first-child{width:36%}.bounced{background:#fff1f1}.comments{background:#fafafa}article{padding:12px;background:white;border-left:3px solid #c6c6c6;margin:8px 0}article p{margin:0 0 8px;color:#525252}.comment-body{white-space:pre-wrap;overflow-wrap:anywhere}@media print{body{padding:0;font-size:11px}thead{display:table-header-group}article{break-inside:avoid}.summary{break-inside:avoid}}@media(max-width:600px){body{padding:12px}th,td{padding:6px;font-size:12px}}
</style></head><body><main>
<h1>Bounced Rate</h1><h2>${escapeHtml(report.release.name)} (${escapeHtml(report.release.projectKey)})</h2>
<p>${escapeHtml(report.from)} to ${escapeHtml(report.to)} (inclusive, UTC)</p><p class="muted">Report refreshed ${time(report.asOf)}</p>
<div class="summary"><div class="metric">Sent to Acceptance Testing<strong>${escapeHtml(report.totalAcceptanceTickets)}</strong></div><div class="metric">Tickets Bounced Back<strong>${escapeHtml(report.bouncedTickets)}</strong></div><div class="metric">Bounced Rate<strong class="rate">${report.bounceRate === null ? '—' : `${escapeHtml(report.bounceRate)}%`}</strong></div></div>
<p>${report.totalAcceptanceTickets ? `${escapeHtml(report.bouncedTickets)} ÷ ${escapeHtml(report.totalAcceptanceTickets)} × 100.` : 'No tickets entered Acceptance Testing in this range, so a bounced rate cannot be calculated.'}</p>
<p class="muted">Each ticket is counted once. Bounced tickets must first enter Acceptance Testing and then Bounced within the selected dates. Current release tickets are used, excluding epics.</p>
<p class="muted">${bounceCommentNote}</p>
${report.tickets.length ? `<table><thead><tr><th>Ticket</th><th>Acceptance Testing (UTC)</th><th>Bounced (UTC)</th><th>Current Status</th></tr></thead><tbody>${tickets}</tbody></table>` : '<p>No tickets to display.</p>'}
</main></body></html>`;
}

export function downloadBouncedRateHtml(report: ReleaseBounceReport): void {
  const url = URL.createObjectURL(new Blob([buildBouncedRateHtml(report)], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  const release = report.release.name.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '').slice(0, 80) || 'release';
  link.href = url;
  link.download = `bounced-rate-${release}-${report.from}-to-${report.to}.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
