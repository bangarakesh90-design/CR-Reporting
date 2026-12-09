import type { JiraWorkItem, JiraSprintMeta } from '../types';

const DONE_STATUSES = ['done', 'closed', 'resolved', 'complete', 'completed'];

// ─── Outlook-compatible status badge ────────────────────────────────────────
// Outlook doesn't support border-radius or flexbox; use a plain colored cell.
function outlookStatusCell(s: string): string {
  const k = s.toLowerCase();
  let bg = '#f3f4f6'; let fg = '#374151';
  if (DONE_STATUSES.includes(k))                      { bg = '#dcfce7'; fg = '#15803d'; }
  else if (k === 'in progress')                       { bg = '#fff7ed'; fg = '#c2410c'; }
  else if (k === 'code review' || k === 'in review')  { bg = '#f3e8ff'; fg = '#7e22ce'; }
  return `<td align="center" bgcolor="${bg}" style="font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;color:${fg};padding:3px 10px;white-space:nowrap">${s}</td>`;
}

// Build the Outlook-safe HTML body (table-based, inline styles, web-safe fonts)
function buildOutlookBody(
  sprintName: string,
  projectName: string,
  assignees: AssigneeSummary[],
  items: JiraWorkItem[],
  meta: JiraSprintMeta | null,
  today: string
): string {
  const totalCommitted = meta?.committedPoints ?? 0;
  const totalCompleted = meta?.completedPoints ?? 0;
  const totalRemaining = Math.max(0, totalCommitted - totalCompleted);

  // Stats summary cells
  const statsCells = totalCommitted > 0 ? `
    <td width="1" style="padding:0 6px"></td>
    <td align="center" bgcolor="#f0fdf4" style="border:1px solid #bbf7d0;padding:10px 18px;font-family:Arial,Helvetica,sans-serif">
      <div style="font-size:22px;font-weight:bold;color:#15803d;font-family:Arial,Helvetica,sans-serif">${totalCompleted}</div>
      <div style="font-size:10px;color:#6b7280;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif">Pts Completed</div>
    </td>
    <td width="1" style="padding:0 6px"></td>
    <td align="center" bgcolor="#fff7ed" style="border:1px solid #fed7aa;padding:10px 18px;font-family:Arial,Helvetica,sans-serif">
      <div style="font-size:22px;font-weight:bold;color:#c2410c;font-family:Arial,Helvetica,sans-serif">${totalRemaining}</div>
      <div style="font-size:10px;color:#6b7280;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif">Pts Remaining</div>
    </td>
    <td width="1" style="padding:0 6px"></td>
    <td align="center" bgcolor="#f9fafb" style="border:1px solid #e5e7eb;padding:10px 18px;font-family:Arial,Helvetica,sans-serif">
      <div style="font-size:22px;font-weight:bold;color:#374151;font-family:Arial,Helvetica,sans-serif">${totalCommitted}</div>
      <div style="font-size:10px;color:#6b7280;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif">Committed</div>
    </td>` : '';

  const assigneeTables = assignees.map(a => {
    const statusSummary = Object.entries(a.statuses)
      .map(([s, count]) => `<b>${s}</b>&nbsp;×${count}`)
      .join('&nbsp;&nbsp;&nbsp;');

    const ticketRows = a.tickets.map(t => {
      const done = DONE_STATUSES.includes(t.status.toLowerCase());
      const titleStyle = `font-family:Arial,Helvetica,sans-serif;font-size:12px;color:${done ? '#9ca3af' : '#111827'};${done ? 'text-decoration:line-through;' : ''}`;
      return `<tr>
        <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-family:'Courier New',Courier,monospace;font-size:11px;color:#c2410c;font-weight:bold;white-space:nowrap">${t.key}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;${titleStyle}">${t.summary}</td>
        <table cellpadding="0" cellspacing="0" border="0" style="display:inline"><tr>${outlookStatusCell(t.status)}</tr></table>
        <td align="center" style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:bold;color:${done ? '#9ca3af' : '#374151'}">${t.storyPoints || '—'}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #f3f4f6;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#6b7280;white-space:nowrap">${t.issueType}</td>
      </tr>`;
    }).join('');

    return `
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e5e7eb;margin-bottom:16px">
      <!-- Assignee header -->
      <tr bgcolor="#f9fafb">
        <td style="padding:12px 14px;border-bottom:1px solid #e5e7eb">
          <table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
            <td style="font-family:Arial,Helvetica,sans-serif">
              <span style="font-size:15px;font-weight:bold;color:#111827">${a.name}</span>
              <span style="font-size:12px;color:#6b7280;margin-left:8px">${a.tickets.length} ticket${a.tickets.length !== 1 ? 's' : ''}</span>
              <br/>
              <span style="font-size:11px;color:#6b7280">${statusSummary}</span>
            </td>
            <td align="right" valign="middle">
              <table cellpadding="0" cellspacing="0" border="1" bordercolor="#fed7aa" bgcolor="#fff7ed"><tr>
                <td align="center" style="padding:6px 14px;font-family:Arial,Helvetica,sans-serif">
                  <div style="font-size:18px;font-weight:bold;color:#c2410c">${a.remainingPoints}</div>
                  <div style="font-size:9px;color:#9a3412;text-transform:uppercase">pts remaining</div>
                </td>
              </tr></table>
            </td>
          </tr></table>
        </td>
      </tr>
      <!-- Column headers -->
      <tr bgcolor="#f9fafb">
        <td style="padding:6px 10px;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;color:#9ca3af;text-transform:uppercase;border-bottom:1px solid #e5e7eb">ID</td>
        <td style="padding:6px 10px;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;color:#9ca3af;text-transform:uppercase;border-bottom:1px solid #e5e7eb">Title</td>
        <td style="padding:6px 10px;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;color:#9ca3af;text-transform:uppercase;border-bottom:1px solid #e5e7eb">Status</td>
        <td align="center" style="padding:6px 10px;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;color:#9ca3af;text-transform:uppercase;border-bottom:1px solid #e5e7eb">Pts</td>
        <td style="padding:6px 10px;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;color:#9ca3af;text-transform:uppercase;border-bottom:1px solid #e5e7eb">Type</td>
      </tr>
      ${ticketRows}
    </table>`;
  }).join('');

  return `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-family:Arial,Helvetica,sans-serif;background:#ffffff">
  <tr><td style="padding:24px 20px">

    <!-- Title block -->
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px"><tr>
      <td valign="top">
        <div style="font-size:10px;font-weight:bold;color:#c2410c;text-transform:uppercase;letter-spacing:1px;font-family:Arial,Helvetica,sans-serif">Daily Stand-up Report</div>
        <div style="font-size:22px;font-weight:bold;color:#111827;font-family:Arial,Helvetica,sans-serif;margin-top:4px">${projectName}</div>
        <div style="font-size:13px;color:#6b7280;font-family:Arial,Helvetica,sans-serif;margin-top:2px">${sprintName}</div>
        <div style="font-size:11px;color:#9ca3af;font-family:Arial,Helvetica,sans-serif;margin-top:2px">${today}</div>
      </td>
      <td valign="top" align="right">
        <table cellpadding="0" cellspacing="0" border="0"><tr>
          ${statsCells}
          <td width="1" style="padding:0 6px"></td>
          <td align="center" bgcolor="#f9fafb" style="border:1px solid #e5e7eb;padding:10px 18px;font-family:Arial,Helvetica,sans-serif">
            <div style="font-size:22px;font-weight:bold;color:#374151;font-family:Arial,Helvetica,sans-serif">${items.length}</div>
            <div style="font-size:10px;color:#6b7280;text-transform:uppercase;font-family:Arial,Helvetica,sans-serif">Tickets</div>
          </td>
        </tr></table>
      </td>
    </tr></table>

    <!-- Assignee tables -->
    ${assigneeTables}

    <!-- Footer -->
    <div style="text-align:center;font-size:10px;color:#d1d5db;font-family:Arial,Helvetica,sans-serif;margin-top:16px">Generated by OmnigoReporting</div>

  </td></tr>
</table>`;
}

// ─── Browser-tab style helpers (can use modern CSS) ─────────────────────────
function statusBg(s: string): string {
  const k = s.toLowerCase();
  if (DONE_STATUSES.includes(k)) return '#dcfce7';
  if (k === 'in progress') return '#fff7ed';
  if (k === 'code review' || k === 'in review') return '#f3e8ff';
  return '#f3f4f6';
}
function statusFg(s: string): string {
  const k = s.toLowerCase();
  if (DONE_STATUSES.includes(k)) return '#15803d';
  if (k === 'in progress') return '#c2410c';
  if (k === 'code review' || k === 'in review') return '#7e22ce';
  return '#374151';
}
function isCodeReview(s: string): boolean {
  const k = s.toLowerCase();
  return k === 'code review' || k === 'in review';
}
function statusSortOrder(s: string): number {
  const k = s.toLowerCase();
  if (k === 'code review' || k === 'in review') return 0;
  if (k === 'in progress') return 1;
  if (k === 'to do' || k === 'todo' || k === 'open' || k === 'backlog') return 2;
  if (DONE_STATUSES.includes(k)) return 99;
  return 3; // other active statuses
}
function daysInCodeReview(dateStr: string | null): number {
  if (!dateStr) return 0;
  const entered = new Date(dateStr).getTime();
  const now = Date.now();
  return Math.floor((now - entered) / 86_400_000);
}

interface AssigneeSummary {
  name: string;
  tickets: JiraWorkItem[];
  remainingPoints: number;
  statuses: Record<string, number>;
}

export function openDailyReportTab(
  sprintName: string,
  projectName: string,
  items: JiraWorkItem[],
  meta: JiraSprintMeta | null
): void {
  // ── Group by assignee ──────────────────────────────────────────────────────
  const map = new Map<string, JiraWorkItem[]>();
  for (const item of items) {
    const name = item.assignee || 'Unassigned';
    if (!map.has(name)) map.set(name, []);
    map.get(name)!.push(item);
  }
  const assignees: AssigneeSummary[] = Array.from(map.entries())
    .map(([name, tickets]) => {
      // Sort: Code Review → In Progress → To-Do → other → Done
      const sorted = [...tickets].sort((a, b) => statusSortOrder(a.status) - statusSortOrder(b.status));
      const remainingPoints = sorted
        .filter(t => !DONE_STATUSES.includes(t.status.toLowerCase()))
        .reduce((s, t) => s + (t.storyPoints || 0), 0);
      const statuses: Record<string, number> = {};
      for (const t of sorted) statuses[t.status] = (statuses[t.status] || 0) + 1;
      return { name, tickets: sorted, remainingPoints, statuses };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });

  const totalCommitted = meta?.committedPoints ?? 0;
  const totalCompleted = meta?.completedPoints ?? 0;
  const totalRemaining = Math.max(0, totalCommitted - totalCompleted);

  // ── Build the Outlook-compatible body ─────────────────────────────────────
  const outlookBody = buildOutlookBody(sprintName, projectName, assignees, items, meta, today);

  // JSON-encode so it embeds safely inside a <script> block
  const escapedOutlook = JSON.stringify(outlookBody);

  // ── Full tab HTML ─────────────────────────────────────────────────────────
  const tabHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Daily Report \u2014 ${sprintName}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,sans-serif;background:#eef2f7;color:#111827;min-height:100vh}

    /* Top bar */
    #topbar{position:sticky;top:0;z-index:200;background:linear-gradient(100deg,#7c2d12 0%,#c2410c 55%,#F26522 100%);padding:0 24px;height:54px;display:flex;align-items:center;gap:14px;box-shadow:0 2px 12px rgba(0,0,0,0.35)}
    #topbar h1{font-size:14px;font-weight:700;color:#fff;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .btn{display:inline-flex;align-items:center;gap:6px;padding:7px 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;transition:background .15s}
    .btn-outlook{background:#0072C6;color:#fff;border:1.5px solid rgba(255,255,255,0.3)}
    .btn-outlook:hover{background:#005a9e}
    .btn-print{background:rgba(255,255,255,0.12);color:#fff;border:1.5px solid rgba(255,255,255,0.35)}
    .btn-print:hover{background:rgba(255,255,255,0.22)}

    /* Page header */
    #page-header{background:linear-gradient(160deg,#7c2d12 0%,#c2410c 50%,#F26522 100%);padding:28px 28px 0;color:#fff}
    .ph-eyebrow{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,0.5);margin-bottom:6px}
    .ph-project{font-size:32px;font-weight:800;color:#fff;margin-bottom:6px;line-height:1.2}
    .ph-sprint{font-size:15px;color:rgba(255,255,255,0.75);margin-bottom:4px}
    .ph-date{font-size:12px;color:rgba(255,255,255,0.48);padding-bottom:22px}

    /* Stats band */
    #stats-band{background:#fff;border-bottom:2px solid #e2e8f0;display:flex;align-items:stretch;overflow-x:auto;box-shadow:0 2px 6px rgba(0,0,0,0.06)}
    .stat-tab{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:14px 28px;white-space:nowrap;gap:3px;min-width:110px;border-right:1px solid #f1f5f9}
    .stat-tab:last-child{border-right:none}
    .stat-tab .num{font-size:28px;font-weight:800;line-height:1}
    .stat-tab .lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#6b7280}

    /* Main */
    #main{padding:20px 28px 48px}

    /* Assignee card */
    .card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;margin-bottom:20px;box-shadow:0 2px 10px rgba(0,0,0,0.06)}
    .card-header{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;background:linear-gradient(90deg,#f9fafb,#f3f4f6);border-bottom:1px solid #e5e7eb;flex-wrap:wrap;gap:8px}
    .avatar{width:38px;height:38px;border-radius:50%;background:linear-gradient(135deg,#F26522,#c2410c);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:15px;flex-shrink:0;box-shadow:0 2px 6px rgba(194,65,12,0.35)}
    .assignee-name{font-size:15px;font-weight:700;color:#111827}
    .ticket-count{font-size:12px;color:#6b7280;margin-top:2px}
    .pts-badge{background:linear-gradient(135deg,#fff7ed,#ffedd5);border:1px solid #fed7aa;border-radius:10px;padding:8px 18px;text-align:center;flex-shrink:0}
    .pts-badge .num{font-size:20px;font-weight:800;color:#c2410c}
    .pts-badge .lbl{font-size:9px;color:#9a3412;text-transform:uppercase;letter-spacing:.05em}
    .status-breakdown{display:flex;flex-wrap:wrap;gap:6px;align-items:center}

    /* Table */
    table{width:100%;border-collapse:collapse}
    thead tr{background:linear-gradient(90deg,#f5f8ff,#eef2fb);border-bottom:2px solid #e2e8f0}
    thead th{padding:10px 14px;text-align:left;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.07em;white-space:nowrap}
    tbody tr{border-bottom:1px solid #f1f5f9;transition:background .1s}
    tbody tr:last-child{border-bottom:none}
    tbody tr:hover{background:#f0f7ff}
    td{padding:10px 14px;vertical-align:middle}
    .key-cell{font-family:monospace;font-size:12px;color:#F26522;font-weight:700;white-space:nowrap}
    .title-cell{font-size:13px;max-width:380px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .pts-cell{text-align:center;font-size:13px;font-weight:700}
    .type-cell{font-size:11px;color:#94a3b8;white-space:nowrap}

    /* Toast */
    #toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#111827;color:#fff;padding:10px 22px;border-radius:8px;font-size:13px;font-weight:500;opacity:0;transition:opacity .3s;pointer-events:none;z-index:999;white-space:nowrap}
    #outlook-staging{position:absolute;left:-9999px;top:0;visibility:hidden}

    #footer{text-align:center;margin-top:18px;font-size:11px;color:#cbd5e1}

    @media print{
      #topbar,#stats-band{position:static!important}
      body{background:#fff}
      .btn-outlook,.btn-print{display:none}
    }
  </style>
</head>
<body>

<!-- Top bar -->
<div id="topbar">
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0">
    <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" stroke="rgba(255,255,255,0.85)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
  <h1>Daily Stand-up Report &mdash; ${sprintName}</h1>
  <button class="btn btn-outlook" onclick="copyForOutlook()">&#128203; Copy for Outlook</button>
  <button class="btn btn-print" onclick="window.print()">&#128424; Print</button>
</div>

<!-- Page header -->
<div id="page-header">
  <div class="ph-eyebrow">Jira &middot; Daily Stand-up Report</div>
  <div class="ph-project">${projectName}</div>
  <div class="ph-sprint">${sprintName}</div>
  <div class="ph-date">${today}</div>
</div>

<!-- Stats band -->
<div id="stats-band">
  <div class="stat-tab">
    <span class="num" style="color:#374151">${items.length}</span>
    <span class="lbl">Total Tickets</span>
  </div>
  <div class="stat-tab">
    <span class="num" style="color:#374151">${assignees.length}</span>
    <span class="lbl">Team Members</span>
  </div>${totalCommitted > 0 ? `
  <div class="stat-tab">
    <span class="num" style="color:#15803d">${totalCompleted}</span>
    <span class="lbl">Pts Completed</span>
  </div>
  <div class="stat-tab">
    <span class="num" style="color:#c2410c">${totalRemaining}</span>
    <span class="lbl">Pts Remaining</span>
  </div>
  <div class="stat-tab">
    <span class="num" style="color:#374151">${totalCommitted}</span>
    <span class="lbl">Pts Committed</span>
  </div>` : ''}
</div>

<!-- Main content -->
<div id="main">
  ${assignees.map(a => {
    const statusBreakdown = Object.entries(a.statuses)
      .map(([s, count]) => `<span style="display:inline-block;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:600;background:${statusBg(s)};color:${statusFg(s)}">${s}</span><span style="font-size:11px;color:#94a3b8;margin-left:3px">×${count}</span>`)
      .join('&nbsp;&nbsp;');
    const rows = a.tickets.map(t => {
      const done = DONE_STATUSES.includes(t.status.toLowerCase());
      const crDays = isCodeReview(t.status) ? daysInCodeReview(t.codeReviewEnteredDate) : 0;
      const crBadge = isCodeReview(t.status)
        ? `<span style="display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;font-size:10px;font-weight:700;background:${crDays >= 3 ? '#fef2f2' : '#faf5ff'};color:${crDays >= 3 ? '#b91c1c' : '#6d28d9'};border:1px solid ${crDays >= 3 ? '#fecaca' : '#ddd6fe'}">&#9203; ${crDays}d in review</span>`
        : '';
      return `<tr>
        <td class="key-cell">${t.key}</td>
        <td class="title-cell" style="color:${done ? '#9ca3af' : '#111827'};text-decoration:${done ? 'line-through' : 'none'}" title="${t.summary.replace(/"/g, '&quot;')}">${t.summary}${crBadge}</td>
        <td><span style="display:inline-block;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:600;background:${statusBg(t.status)};color:${statusFg(t.status)}">${t.status}</span></td>
        <td class="pts-cell" style="color:${done ? '#9ca3af' : '#374151'}">${t.storyPoints || '&mdash;'}</td>
        <td class="type-cell">${t.issueType}</td>
      </tr>`;
    }).join('');
    return `<div class="card">
      <div class="card-header">
        <div style="display:flex;align-items:center;gap:12px">
          <div class="avatar">${a.name.charAt(0).toUpperCase()}</div>
          <div>
            <div class="assignee-name">${a.name}</div>
            <div class="ticket-count">${a.tickets.length} ticket${a.tickets.length !== 1 ? 's' : ''}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;justify-content:flex-end">
          <div class="status-breakdown">${statusBreakdown}</div>
          <div class="pts-badge">
            <div class="num">${a.remainingPoints}</div>
            <div class="lbl">pts remaining</div>
          </div>
        </div>
      </div>
      <table>
        <thead><tr>
          <th>ID</th><th>Title</th><th>Status</th><th style="text-align:center">Pts</th><th>Type</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  }).join('')}
  <div id="footer">Generated by OmnigoReporting &mdash; ${new Date().toISOString()}</div>
</div>

<div id="outlook-staging"></div>
<div id="toast"></div>

<script>
  var OUTLOOK_HTML = ${escapedOutlook};

  async function copyForOutlook() {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/html': new Blob([OUTLOOK_HTML], { type: 'text/html' }) })
      ]);
      showToast('\u2713 Copied! Open Outlook, create a new email, and press Ctrl+V');
    } catch (_e) {
      var stage = document.getElementById('outlook-staging');
      stage.innerHTML = OUTLOOK_HTML;
      var range = document.createRange();
      range.selectNodeContents(stage);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      var ok = document.execCommand('copy');
      sel.removeAllRanges();
      stage.innerHTML = '';
      showToast(ok
        ? '\u2713 Copied! Paste into Outlook with Ctrl+V'
        : '\u26a0 Copy failed \u2014 try selecting all (Ctrl+A) and copying manually');
    }
  }

  function showToast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(t._timer);
    t._timer = setTimeout(function() { t.style.opacity = '0'; }, 4000);
  }
<\/script>
</body>
</html>`;

  const blob = new Blob([tabHtml], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
