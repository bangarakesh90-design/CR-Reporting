import type { AdoPr } from '../api';

export function openPrReportTab(projectName: string, repos: string[], prs: AdoPr[]): void {
  const today = new Date().toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric'
  });
  const repoLabel = repos.length === 1 ? repos[0] : `${repos.length} repositories`;

  function ds(dateStr: string): number {
    return Math.max(0, Math.floor((Date.now() - new Date(dateStr).getTime()) / 86_400_000));
  }

  const cnt7plus  = prs.filter(p => ds(p.createdAt) >= 7).length;
  const cnt3to6   = prs.filter(p => { const d = ds(p.createdAt); return d >= 3 && d < 7; }).length;
  const cntDraft  = prs.filter(p => p.isDraft).length;
  const cntNoVote = prs.filter(p => p.reviewers.every(r => r.vote === 0)).length;

  const prsJson = JSON.stringify(prs).replace(/<\//g, '<\\/');

  const repoTabs = [
    `<button class="repo-tab active" onclick="setRepo('all')" data-repo="all">All Repos</button>`,
    ...repos.map(r =>
      `<button class="repo-tab" onclick="setRepo('${r.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}')" data-repo="${r}">${r}</button>`
    ),
  ].join('');

  const tabHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Open PRs \u2014 ${repoLabel}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,sans-serif;background:#f0f2f5;color:#111827;min-height:100vh}

    /* ── Top Bar ── */
    #topbar{position:sticky;top:0;z-index:200;background:#fff;border-bottom:1px solid #e2e8f0;padding:0 28px;height:60px;display:flex;align-items:center;gap:16px;box-shadow:0 1px 4px rgba(0,0,0,0.07)}
    #topbar-left{display:flex;flex-direction:column;justify-content:center;flex:1;min-width:0}
    #topbar-title{font-size:17px;font-weight:700;color:#0f172a;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #topbar-sub{font-size:11px;color:#94a3b8;margin-top:1px}
    #search{background:#f8fafc;border:1.5px solid #e2e8f0;border-radius:8px;padding:8px 14px 8px 36px;color:#1e293b;font-size:13px;width:240px;outline:none;transition:border-color 0.15s;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5'%3E%3Ccircle cx='11' cy='11' r='8'/%3E%3Cpath d='m21 21-4.35-4.35'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:11px center}
    #search::placeholder{color:#94a3b8}
    #search:focus{border-color:#0078D4;background:#fff}
    .btn-top{display:inline-flex;align-items:center;gap:6px;padding:7px 16px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;transition:all 0.15s;white-space:nowrap}
    .btn-excel{border:1.5px solid #d1d5db;background:#fff;color:#374151}
    .btn-excel:hover{border-color:#0078D4;color:#0078D4;background:#f0f7ff}
    .btn-print{border:1.5px solid #d1d5db;background:#fff;color:#374151}
    .btn-print:hover{border-color:#374151;background:#f8fafc}

    /* ── Metric Cards ── */
    #metric-row{display:flex;gap:14px;padding:20px 28px 0;flex-wrap:wrap}
    .metric-card{background:#fff;border:1.5px solid #e2e8f0;border-radius:12px;padding:16px 20px;cursor:pointer;transition:border-color 0.15s,box-shadow 0.15s;min-width:120px;flex:1}
    .metric-card:hover{border-color:#93c5fd;box-shadow:0 2px 10px rgba(0,120,212,0.1)}
    .metric-card.active{border-color:#0078D4;box-shadow:0 0 0 3px rgba(0,120,212,0.12)}
    .metric-card.alert{border-left:4px solid #ef4444}
    .metric-card.active.alert{border-color:#ef4444;box-shadow:0 0 0 3px rgba(239,68,68,0.12)}
    .mc-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;margin-bottom:6px}
    .mc-num{font-size:30px;font-weight:800;line-height:1;color:#0f172a}
    .mc-all .mc-num{color:#1d4ed8}
    .mc-7plus .mc-num{color:#dc2626}
    .mc-mid .mc-num{color:#d97706}
    .mc-nv .mc-num{color:#374151}
    .mc-draft .mc-num{color:#7c3aed}

    /* ── Repo Tabs ── */
    #repo-tabs{display:flex;gap:0;padding:18px 28px 0;border-bottom:2px solid #e2e8f0;overflow-x:auto}
    .repo-tab{padding:10px 20px;font-size:13px;font-weight:600;color:#64748b;cursor:pointer;border:none;background:transparent;border-bottom:3px solid transparent;margin-bottom:-2px;transition:color 0.15s,border-color 0.15s;white-space:nowrap}
    .repo-tab:hover{color:#0f172a}
    .repo-tab.active{color:#0078D4;border-bottom-color:#0078D4}

    /* ── PR Cards ── */
    #main{padding:20px 28px 48px}
    #cards{display:flex;flex-direction:column;gap:12px}
    .pr-card{background:#fff;border:1.5px solid #e2e8f0;border-radius:12px;padding:18px 20px;display:flex;align-items:flex-start;gap:16px;transition:border-color 0.15s,box-shadow 0.15s;cursor:pointer}
    .pr-card:hover{border-color:#93c5fd;box-shadow:0 2px 12px rgba(0,120,212,0.1)}
    .pr-card-body{flex:1;min-width:0}
    .pr-card-top{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px}
    .pc-num{font-family:monospace;font-size:12px;font-weight:700;color:#0078D4;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:3px 9px;text-decoration:none;white-space:nowrap}
    .pc-num:hover{background:#dbeafe}
    .badge-active{display:inline-block;padding:3px 11px;border-radius:999px;font-size:11px;font-weight:700;background:#f0fdf4;color:#15803d;border:1px solid #bbf7d0}
    .badge-draft{display:inline-block;padding:3px 11px;border-radius:999px;font-size:11px;font-weight:700;background:#f3f4f6;color:#6b7280;border:1px solid #e5e7eb}
    .pc-created{font-size:12px;color:#94a3b8}
    .pc-age-r{display:inline-block;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:700;background:#fef2f2;color:#dc2626;border:1px solid #fecaca}
    .pc-age-a{display:inline-block;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:700;background:#fffbeb;color:#d97706;border:1px solid #fde68a}
    .pc-age-g{display:inline-block;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:700;background:#f8fafc;color:#64748b;border:1px solid #e2e8f0}
    .pc-repo{font-size:11px;font-weight:600;color:#7c3aed;background:#f5f3ff;border:1px solid #ddd6fe;border-radius:5px;padding:2px 8px;font-family:monospace}
    .pr-title{font-size:15px;font-weight:700;color:#0f172a;text-decoration:none;line-height:1.4;display:block;margin-bottom:8px}
    .pr-title:hover{color:#0078D4}
    .pr-card-bottom{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
    .pc-comments{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600;color:#64748b}
    .pc-comments svg{opacity:0.6}
    .rv-avatars{display:inline-flex;align-items:center;gap:0}
    .rv-avatar{width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;border:2px solid #fff;margin-left:-6px;flex-shrink:0;position:relative}
    .rv-avatar:first-child{margin-left:0}
    .rv-avatar[title]{cursor:default}
    .rv-req-dot{position:absolute;top:-1px;right:-1px;width:8px;height:8px;background:#ef4444;border-radius:50%;border:1.5px solid #fff}
    .rv-label{font-size:12px;color:#64748b;margin-left:6px}
    .rv-vote-approved{outline:2px solid #22c55e}
    .rv-vote-wait{outline:2px solid #f59e0b}
    .rv-vote-rejected{outline:2px solid #ef4444}

    /* ── Last Comment ── */
    .last-comment{margin-top:10px;padding:8px 12px;background:#f8fafc;border-left:3px solid #cbd5e1;border-radius:0 8px 8px 0}
    .cm-meta{font-size:10px;font-weight:700;color:#64748b;margin-bottom:3px;display:flex;align-items:center;gap:6px}
    .cm-text{font-size:11px;color:#475569;line-height:1.55;word-break:break-word}
    .cm-status{display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;white-space:nowrap}
    .cms-active{background:#fee2e2;color:#991b1b;border:1px solid #fca5a5}
    .cms-fixed{background:#dcfce7;color:#15803d;border:1px solid #86efac}
    .cms-byDesign{background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd}
    .cms-pending{background:#fef9c3;color:#854d0e;border:1px solid #fde047}
    .cms-wontFix{background:#f3f4f6;color:#6b7280;border:1px solid #d1d5db}
    .cms-closed{background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc}
    .cms-unknown{background:#f3f4f6;color:#9ca3af;border:1px solid #e5e7eb}

    /* ── Review PR Button ── */
    .pr-card-action{display:flex;align-items:center;flex-shrink:0}
    .btn-review{display:inline-flex;align-items:center;gap:6px;padding:9px 18px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;border:none;background:#0f2d5e;color:#fff;transition:background 0.15s;white-space:nowrap;text-decoration:none}
    .btn-review:hover{background:#0078D4}

    /* ── PR Summary Table ── */
    #pr-table-wrap{padding:18px 28px 0;display:none}
    #pr-table-wrap.visible{display:block}
    .pr-table-title{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#64748b;margin-bottom:10px}
    #pr-table{width:100%;border-collapse:collapse;background:#fff;border-radius:10px;overflow:hidden;border:1.5px solid #e2e8f0;font-size:13px}
    #pr-table thead tr{background:#f1f5f9}
    #pr-table th{padding:10px 14px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#64748b;border-bottom:1.5px solid #e2e8f0;white-space:nowrap}
    #pr-table td{padding:10px 14px;border-bottom:1px solid #f1f5f9;vertical-align:middle}
    #pr-table tbody tr:last-child td{border-bottom:none}
    #pr-table tbody tr:hover{background:#f8fafc}
    .pt-num{font-family:monospace;font-weight:700;color:#0078D4}
    .pt-link{color:#0078D4;text-decoration:none;font-weight:500;white-space:nowrap}
    .pt-link:hover{text-decoration:underline}
    .pt-days-r{display:inline-block;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:700;background:#fef2f2;color:#dc2626;border:1px solid #fecaca}
    .pt-days-a{display:inline-block;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:700;background:#fffbeb;color:#d97706;border:1px solid #fde68a}
    .pt-days-g{display:inline-block;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:700;background:#f8fafc;color:#64748b;border:1px solid #e2e8f0}

    /* ── Empty / Footer ── */
    #empty-state{display:none;text-align:center;padding:72px 20px;background:#fff;border-radius:12px;border:1.5px solid #e2e8f0}
    #empty-state .es-icon{font-size:48px;margin-bottom:12px;color:#cbd5e1}
    #empty-state p{font-size:14px;color:#94a3b8}
    #footer{text-align:center;margin-top:20px;font-size:11px;color:#cbd5e1}

    @media print{
      #topbar{position:static!important;box-shadow:none}
      body{background:#fff}
      #search,.btn-top,.pr-card-action{display:none!important}
      .pr-card{break-inside:avoid}
    }
  </style>
</head>
<body>

<!-- Top Bar -->
<div id="topbar">
  <div id="topbar-left">
    <div id="topbar-title">${projectName}</div>
    <div id="topbar-sub">Azure DevOps &middot; Pull Request Report &bull; ${today}</div>
  </div>
  <input id="search" type="text" placeholder="Quick Search PRs&hellip;" oninput="applyFilters()"/>
  <button class="btn-top btn-excel" onclick="exportExcel()">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    Export Excel
  </button>
  <button class="btn-top btn-print" onclick="window.print()">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
    Print
  </button>
</div>

<!-- Metric Cards -->
<div id="metric-row">
  <div class="metric-card mc-all active" onclick="setFilter('all')" data-filter="all">
    <div class="mc-label">All Open</div>
    <div class="mc-num" id="cnt-all">${prs.length}</div>
  </div>
  <div class="metric-card mc-7plus alert" onclick="setFilter('7plus')" data-filter="7plus">
    <div class="mc-label">7+ Days</div>
    <div class="mc-num" id="cnt-7plus">${cnt7plus}</div>
  </div>
  <div class="metric-card mc-mid" onclick="setFilter('3to6')" data-filter="3to6">
    <div class="mc-label">3&ndash;6 Days</div>
    <div class="mc-num" id="cnt-3to6">${cnt3to6}</div>
  </div>
  <div class="metric-card mc-nv" onclick="setFilter('novote')" data-filter="novote">
    <div class="mc-label">No Votes Yet</div>
    <div class="mc-num" id="cnt-nv">${cntNoVote}</div>
  </div>
  <div class="metric-card mc-draft" onclick="setFilter('draft')" data-filter="draft">
    <div class="mc-label">Draft PRs</div>
    <div class="mc-num" id="cnt-draft">${cntDraft}</div>
  </div>
</div>

<!-- Repo Tabs -->
<div id="repo-tabs">
  ${repoTabs}
</div>

<!-- PR Summary Table (All Repos tab only) -->
<div id="pr-table-wrap">
  <div class="pr-table-title">Open Pull Requests</div>
  <table id="pr-table">
    <thead>
      <tr>
        <th>PR #</th>
        <th>Repo</th>
        <th>Pull Request Link</th>
        <th>Days Open</th>
      </tr>
    </thead>
    <tbody id="pr-table-body"></tbody>
  </table>
</div>

<!-- PR Cards -->
<div id="main">
  <div id="cards"></div>
  <div id="empty-state">
    <div class="es-icon">&#10003;</div>
    <p>No pull requests match the current filter.</p>
  </div>
  <div id="footer">Generated by OmnigoReporting &mdash; ${new Date().toISOString()}</div>
</div>

<script>
var ALL_PRS = ${prsJson};
var activeFilter = 'all';
var activeRepo   = 'all';

var AVATAR_COLORS = ['#2563eb','#7c3aed','#db2777','#059669','#d97706','#0891b2','#dc2626','#65a30d'];
function avatarColor(name) {
  var s = String(name || 'X');
  var h = 0;
  for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) & 0xffff;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function initials(name) {
  var parts = String(name || '').trim().split(/\\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return String(name || '?').slice(0, 2).toUpperCase();
}

function daysSince(d) {
  return Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400000));
}
function esc(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function setFilter(f) {
  activeFilter = f;
  document.querySelectorAll('.metric-card').forEach(function(el) {
    el.classList.toggle('active', el.dataset.filter === f);
  });
  applyFilters();
}
function setRepo(r) {
  activeRepo = r;
  document.querySelectorAll('.repo-tab').forEach(function(el) {
    el.classList.toggle('active', el.dataset.repo === r);
  });
  updateCounts();
  applyFilters();
}
function updateCounts() {
  var base = activeRepo === 'all' ? ALL_PRS : ALL_PRS.filter(function(p) { return p.repo === activeRepo; });
  document.getElementById('cnt-all').textContent   = base.length;
  document.getElementById('cnt-7plus').textContent = base.filter(function(p) { return daysSince(p.createdAt) >= 7; }).length;
  document.getElementById('cnt-3to6').textContent  = base.filter(function(p) { var d=daysSince(p.createdAt); return d>=3&&d<7; }).length;
  document.getElementById('cnt-nv').textContent    = base.filter(function(p) { return p.reviewers.every(function(r){ return r.vote===0; }); }).length;
  document.getElementById('cnt-draft').textContent = base.filter(function(p) { return p.isDraft; }).length;
}

function applyFilters() {
  var q = (document.getElementById('search').value || '').toLowerCase().trim();
  var filtered = ALL_PRS.filter(function(pr) {
    var d = daysSince(pr.createdAt);
    if (activeRepo !== 'all' && pr.repo !== activeRepo) return false;
    if (activeFilter === '7plus'  && d < 7)             return false;
    if (activeFilter === '3to6'   && (d < 3 || d >= 7)) return false;
    if (activeFilter === 'novote' && !pr.reviewers.every(function(r) { return r.vote === 0; })) return false;
    if (activeFilter === 'draft'  && !pr.isDraft)        return false;
    if (q) {
      var hay = (pr.title + ' ' + pr.createdBy + ' ' + pr.repo + ' ' + pr.id + ' ' + pr.sourceBranch + ' ' + pr.targetBranch).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  var cardsHtml = filtered.map(function(pr) {
    var d   = daysSince(pr.createdAt);
    var ageCls = d >= 7 ? 'pc-age-r' : d >= 3 ? 'pc-age-a' : 'pc-age-g';

    // Reviewer avatars
    var rvHtml = '';
    if (pr.reviewers.length === 0) {
      rvHtml = '<span style="font-size:12px;color:#94a3b8">No reviewers</span>';
    } else {
      var avatars = pr.reviewers.map(function(r) {
        var bg = avatarColor(r.name);
        var voteCls = r.vote === 10 || r.vote === 5 ? ' rv-vote-approved'
                    : r.vote === -10 ? ' rv-vote-rejected'
                    : r.vote === -5  ? ' rv-vote-wait' : '';
        var reqDot = r.isRequired ? '<span class="rv-req-dot"></span>' : '';
        return '<span class="rv-avatar' + voteCls + '" style="background:' + bg + '" title="' + esc(r.name) + (r.isRequired ? ' (required)' : '') + '">'
          + initials(r.name) + reqDot + '</span>';
      }).join('');
      var rvNames = pr.reviewers.map(function(r) { return r.name + (r.isRequired ? ' *req' : ''); }).join(', ');
      rvHtml = '<span class="rv-avatars">' + avatars + '</span>'
             + '<span class="rv-label">Reviewers: ' + esc(rvNames) + '</span>';
    }

    // Comment count
    var cmCountHtml = pr.commentCount > 0
      ? '<span class="pc-comments"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' + pr.commentCount + '</span>'
      : '';

    // Last comment
    var cmHtml = '';
    if (pr.lastComment && pr.lastComment.text) {
      var dStr = pr.lastComment.date ? new Date(pr.lastComment.date).toLocaleDateString() : '';
      var cmStatus = pr.lastComment.status || 'unknown';
      var cmStatusLabel = { active:'Active', fixed:'Fixed', byDesign:'By Design', pending:'Pending', wontFix:"Won't Fix", closed:'Closed', unknown:'Discussion' }[cmStatus] || cmStatus;
      var cmStatusCls = 'cms-' + (['active','fixed','byDesign','pending','wontFix','closed'].indexOf(cmStatus) >= 0 ? cmStatus : 'unknown');
      cmHtml = '<div class="last-comment">'
        + '<div class="cm-meta"><span>' + esc(pr.lastComment.author)
        + (dStr ? ' <span style="font-weight:400;color:#94a3b8">&middot; ' + dStr + '</span>' : '')
        + '</span><span class="cm-status ' + cmStatusCls + '">' + cmStatusLabel + '</span></div>'
        + '<div class="cm-text">' + esc(pr.lastComment.text) + '</div>'
        + '</div>';
    }

    return '<div class="pr-card" onclick="window.open(\\'' + esc(pr.url) + '\\',\\'_blank\\')">'
      + '<div class="pr-card-body">'
      + '<div class="pr-card-top">'
      + '<a class="pc-num" href="' + esc(pr.url) + '" target="_blank" onclick="event.stopPropagation()">#' + pr.id + '</a>'
      + (pr.isDraft ? '<span class="badge-draft">Draft</span>' : '<span class="badge-active">Active</span>')
      + '<span class="pc-created">Created by ' + esc(pr.createdBy) + '</span>'
      + '<span class="' + ageCls + '">' + d + 'd old</span>'
      + '<span class="pc-repo">' + esc(pr.repo) + '</span>'
      + '</div>'
      + '<a class="pr-title" href="' + esc(pr.url) + '" target="_blank" onclick="event.stopPropagation()">' + esc(pr.title) + '</a>'
      + '<div class="pr-card-bottom">' + cmCountHtml + rvHtml + '</div>'
      + cmHtml
      + '</div>'
      + '<div class="pr-card-action">'
      + '<a class="btn-review" href="' + esc(pr.url) + '" target="_blank" onclick="event.stopPropagation()">'
      + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
      + 'Review PR</a>'
      + '</div>'
      + '</div>';
  }).join('');
  document.getElementById('cards').innerHTML = cardsHtml;
  var isEmpty = filtered.length === 0;
  document.getElementById('empty-state').style.display = isEmpty ? 'block' : 'none';
  document.getElementById('cards').style.display       = isEmpty ? 'none'  : '';

  // Summary table — shown only on All Repos tab
  var tableWrap = document.getElementById('pr-table-wrap');
  if (activeRepo === 'all') {
    tableWrap.classList.add('visible');
    var tableRows = filtered.map(function(pr) {
      var d = daysSince(pr.createdAt);
      var dayCls = d >= 7 ? 'pt-days-r' : d >= 3 ? 'pt-days-a' : 'pt-days-g';
      return '<tr>'
        + '<td><span class="pt-num">#' + pr.id + '</span></td>'
        + '<td><span class="pc-repo">' + esc(pr.repo) + '</span></td>'
        + '<td><a class="pt-link" href="' + esc(pr.url) + '" target="_blank">' + esc(pr.title) + '</a></td>'
        + '<td><span class="' + dayCls + '">' + d + ' day' + (d === 1 ? '' : 's') + '</span></td>'
        + '</tr>';
    }).join('');
    document.getElementById('pr-table-body').innerHTML = tableRows || '<tr><td colspan="4" style="text-align:center;color:#94a3b8;padding:20px">No pull requests match the current filter.</td></tr>';
  } else {
    tableWrap.classList.remove('visible');
  }
}

updateCounts();
applyFilters();

function escXml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}
function xlCell(v, type) {
  return '<Cell><Data ss:Type="' + (type || 'String') + '">' + escXml(v) + '</Data></Cell>';
}
function exportExcel() {
  var q = (document.getElementById('search').value || '').toLowerCase().trim();
  var rows = ALL_PRS.filter(function(pr) {
    var d = daysSince(pr.createdAt);
    if (activeRepo !== 'all' && pr.repo !== activeRepo) return false;
    if (activeFilter === '7plus'  && d < 7)             return false;
    if (activeFilter === '3to6'   && (d < 3 || d >= 7)) return false;
    if (activeFilter === 'novote' && !pr.reviewers.every(function(r) { return r.vote === 0; })) return false;
    if (activeFilter === 'draft'  && !pr.isDraft)        return false;
    if (q) {
      var hay = (pr.title + ' ' + pr.createdBy + ' ' + pr.repo + ' ' + pr.id + ' ' + pr.sourceBranch + ' ' + pr.targetBranch).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
  var voteLabel = function(v) {
    if (v === 10)  return 'Approved';
    if (v === 5)   return 'Approved with Suggestions';
    if (v === -5)  return 'Waiting for Author';
    if (v === -10) return 'Rejected';
    return 'No Vote';
  };
  var dataRows = rows.map(function(pr) {
    var d = daysSince(pr.createdAt);
    var reviewers = pr.reviewers.map(function(r) {
      return r.name + ' (' + voteLabel(r.vote) + (r.isRequired ? ', Required' : '') + ')';
    }).join('; ');
    return '<Row>'
      + xlCell(pr.repo) + xlCell(pr.id, 'Number') + xlCell(pr.url)
      + xlCell(pr.isDraft ? 'Draft' : 'Active') + xlCell(pr.title)
      + xlCell(pr.sourceBranch + ' -> ' + pr.targetBranch) + xlCell(pr.createdBy)
      + xlCell(new Date(pr.createdAt).toLocaleDateString()) + xlCell(d, 'Number')
      + xlCell(pr.commentCount, 'Number')
      + xlCell(pr.lastComment ? pr.lastComment.text : '')
      + xlCell(pr.lastComment ? (pr.lastComment.status || '') : '')
      + xlCell(reviewers) + '</Row>';
  }).join('');
  var xml = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>'
    + '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'
    + '<Styles><Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#D9E1F2" ss:Pattern="Solid"/></Style></Styles>'
    + '<Worksheet ss:Name="Open PRs"><Table>'
    + '<Row>' + xlCell('Repo') + xlCell('PR #') + xlCell('URL') + xlCell('Status')
    + xlCell('Title') + xlCell('Source -> Target Branch') + xlCell('Author')
    + xlCell('Created Date') + xlCell('Age (Days)') + xlCell('Comments')
    + xlCell('Last Comment') + xlCell('Comment Status') + xlCell('Reviewers') + '</Row>'
    + dataRows + '</Table></Worksheet></Workbook>';
  var blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'OpenPRs_' + new Date().toISOString().slice(0,10) + '.xls';
  document.body.appendChild(a); a.click();
  setTimeout(function() { URL.revokeObjectURL(a.href); document.body.removeChild(a); }, 5000);
}
</script>
</body>
</html>`;

  const blob = new Blob([tabHtml], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}
