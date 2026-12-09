import { useState, useRef, useEffect } from 'react';
import html2canvas from 'html2canvas';
import type { DashboardData, JiraEpic, JiraWorkItem } from '../../types';

interface Props {
  dashboardRef: React.RefObject<HTMLDivElement | null>;
  data: DashboardData;
  sortedEpics: JiraEpic[];
}

function pct(epic: JiraEpic) {
  return epic.totalStories > 0 ? Math.round((epic.completedStories / epic.totalStories) * 100) : 0;
}

function priorityColor(p: string): string {
  const k = p.toLowerCase();
  if (k.includes('1') || k === 'highest' || k === 'critical' || k.includes('stopper')) return '#dc2626';
  if (k.includes('2') || k === 'high') return '#ea580c';
  if (k.includes('3') || k === 'medium') return '#d97706';
  if (k.includes('4') || k === 'low') return '#2563eb';
  return '#6b7280';
}

function statusBg(s: string): string {
  const k = s.toLowerCase();
  if (k === 'done' || k === 'closed' || k === 'resolved') return '#dcfce7';
  if (k === 'in progress') return '#fff7ed';
  if (k === 'code review' || k === 'in review') return '#f3e8ff';
  return '#f3f4f6';
}
function statusFg(s: string): string {
  const k = s.toLowerCase();
  if (k === 'done' || k === 'closed' || k === 'resolved') return '#15803d';
  if (k === 'in progress') return '#c2410c';
  if (k === 'code review' || k === 'in review') return '#7e22ce';
  return '#374151';
}

const DONUT_COLORS = ['#F26522','#fb923c','#fdba74','#fed7aa','#fde68a','#bbf7d0','#a7f3d0','#6ee7b7'];

function buildDonutSvg(epics: JiraEpic[], pngInfo?: { url: string; displayW: number; displayH: number }): string {
  // epics are already pre-filtered by DashboardPage (Phase 1 only for iTrak, all for others)
  if (epics.length === 0) {
    return '<p style="color:#9ca3af;text-align:center;padding:24px;font-size:13px">No epics to display</p>';
  }
  const total = epics.reduce((s, e) => s + Math.max(e.totalStories, 1), 0);
  const totalCompleted = epics.reduce((s, e) => s + e.completedStories, 0);
  const totalStories = epics.reduce((s, e) => s + e.totalStories, 0);
  const overallPct = totalStories > 0 ? Math.round((totalCompleted / totalStories) * 100) : 0;

  // Donut dimensions — legend rendered below as HTML, not inside SVG
  const cx = 110; const cy = 110; const R = 95; const r = 62;
  const W = 220; const H = 220;
  const gap = 0.02;

  let angle = -Math.PI / 2;
  let paths = '';
  for (let i = 0; i < epics.length; i++) {
    const slice = (Math.max(epics[i].totalStories, 1) / total) * (2 * Math.PI) - gap;
    const a1 = angle + gap / 2;
    const a2 = a1 + slice;
    const x1 = cx + R * Math.cos(a1); const y1 = cy + R * Math.sin(a1);
    const x2 = cx + R * Math.cos(a2); const y2 = cy + R * Math.sin(a2);
    const ix1 = cx + r * Math.cos(a2); const iy1 = cy + r * Math.sin(a2);
    const ix2 = cx + r * Math.cos(a1); const iy2 = cy + r * Math.sin(a1);
    const large = slice > Math.PI ? 1 : 0;
    const color = DONUT_COLORS[i % DONUT_COLORS.length];
    paths += `<path d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${ix1.toFixed(2)} ${iy1.toFixed(2)} A ${r} ${r} 0 ${large} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)} Z" fill="${color}"/>`;
    angle += Math.max(epics[i].totalStories, 1) / total * 2 * Math.PI;
  }

  // Legend as HTML rows below the SVG
  const legendRows = epics.map((e, i) => {
    const color = DONUT_COLORS[i % DONUT_COLORS.length];
    const label = e.summary.replace(/\[.*?\]\s*/g, '');
    const p = pct(e);
    return `<div style="display:flex;align-items:center;gap:8px;padding:3px 0;font-size:12px;min-width:0">
      <span style="flex-shrink:0;width:10px;height:10px;border-radius:2px;background:${color};display:inline-block"></span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#374151" title="${label}">${label}</span>
      <span style="flex-shrink:0;font-weight:700;color:${p === 100 ? '#16a34a' : '#F26522'}">${p}%</span>
    </div>`;
  }).join('');

  // For email (Outlook strips SVG): use a pre-rendered PNG <img> instead
  const chartEl = pngInfo
    ? `<img src="${pngInfo.url}" width="${pngInfo.displayW}" height="${pngInfo.displayH}" style="display:block;margin:0 auto" alt="Epic Progress Donut"/>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" style="width:${W}px;height:${H}px;display:block">
        ${paths}
        <circle cx="${cx}" cy="${cy}" r="${r - 2}" fill="white"/>
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="26" font-weight="700" fill="#111827">${overallPct}%</text>
        <text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="11" fill="#9ca3af">complete</text>
      </svg>`;

  return `<div style="display:flex;flex-direction:column;align-items:center;gap:12px">
  <div style="position:relative;display:inline-flex;align-items:center;justify-content:center">
    ${chartEl}
  </div>
  <div style="width:100%;padding:0 8px">${legendRows}</div>
</div>`;
}

// Draws donut + legend natively via Canvas 2D at 4x — no SVG rasterise step, crisp at any display size
export async function buildDonutPng(epics: JiraEpic[]): Promise<{ url: string; displayW: number; displayH: number }> {
  if (epics.length === 0) return { url: '', displayW: 0, displayH: 0 };

  const total        = epics.reduce((s, e) => s + Math.max(e.totalStories, 1), 0);
  const totalCompleted = epics.reduce((s, e) => s + e.completedStories, 0);
  const totalStories = epics.reduce((s, e) => s + e.totalStories, 0);
  const overallPct   = totalStories > 0 ? Math.round((totalCompleted / totalStories) * 100) : 0;

  const SCALE   = 4;      // render at 4× → crisp on retina + email clients
  const W       = 300;    // logical canvas width (px)
  const CX      = 150;    // donut centre x
  const CY      = 160;    // donut centre y
  const R_OUT   = 125;    // outer radius
  const R_IN    = 80;     // inner radius
  const GAP     = 0.025;  // gap between slices (radians)
  const ROW_H   = 28;     // legend row height
  const LEG_TOP = CY + R_OUT + 20;
  const CANVAS_H = LEG_TOP + epics.length * ROW_H + 20;

  const canvas = document.createElement('canvas');
  canvas.width  = W * SCALE;
  canvas.height = CANVAS_H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, CANVAS_H);

  // --- Donut slices ---
  let angle = -Math.PI / 2;
  for (let i = 0; i < epics.length; i++) {
    const fraction = Math.max(epics[i].totalStories, 1) / total;
    const sweep    = fraction * 2 * Math.PI - GAP;
    const a1 = angle + GAP / 2;
    const a2 = a1 + sweep;
    ctx.beginPath();
    ctx.arc(CX, CY, R_OUT, a1, a2);
    ctx.arc(CX, CY, R_IN,  a2, a1, true);
    ctx.closePath();
    ctx.fillStyle = DONUT_COLORS[i % DONUT_COLORS.length];
    ctx.fill();
    angle += fraction * 2 * Math.PI;
  }

  // White centre hole
  ctx.beginPath();
  ctx.arc(CX, CY, R_IN - 1, 0, 2 * Math.PI);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Centre text
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#111827';
  ctx.font      = `bold 34px "Segoe UI", Arial, sans-serif`;
  ctx.fillText(`${overallPct}%`, CX, CY - 8);
  ctx.fillStyle = '#9ca3af';
  ctx.font      = `14px "Segoe UI", Arial, sans-serif`;
  ctx.fillText('complete', CX, CY + 16);

  // --- Legend rows ---
  ctx.textAlign    = 'left';
  ctx.textBaseline = 'alphabetic';
  const FONT = `"Segoe UI", Arial, sans-serif`;
  epics.forEach((e, i) => {
    const y      = LEG_TOP + i * ROW_H;
    const color  = DONUT_COLORS[i % DONUT_COLORS.length];
    const label  = e.summary.replace(/\[.*?\]\s*/g, '');
    const p      = pct(e);
    const pctStr = `${p}%`;

    // Rounded swatch
    const sx = 8; const sy = y + 7; const sw = 13; const sh = 13; const sr = 3;
    ctx.beginPath();
    ctx.moveTo(sx + sr, sy);
    ctx.lineTo(sx + sw - sr, sy); ctx.quadraticCurveTo(sx + sw, sy, sx + sw, sy + sr);
    ctx.lineTo(sx + sw, sy + sh - sr); ctx.quadraticCurveTo(sx + sw, sy + sh, sx + sw - sr, sy + sh);
    ctx.lineTo(sx + sr, sy + sh); ctx.quadraticCurveTo(sx, sy + sh, sx, sy + sh - sr);
    ctx.lineTo(sx, sy + sr); ctx.quadraticCurveTo(sx, sy, sx + sr, sy);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // Percentage — right-aligned bold
    ctx.font = `bold 13px ${FONT}`;
    ctx.fillStyle = p === 100 ? '#16a34a' : '#F26522';
    const pctW = ctx.measureText(pctStr).width;
    ctx.fillText(pctStr, W - 8 - pctW, y + 19);

    // Label — truncated
    const maxW = W - 28 - 8 - pctW - 8;
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = '#374151';
    let lbl = label;
    if (ctx.measureText(lbl).width > maxW) {
      while (lbl.length > 0 && ctx.measureText(lbl + '\u2026').width > maxW) lbl = lbl.slice(0, -1);
      lbl += '\u2026';
    }
    ctx.fillText(lbl, 27, y + 19);
  });

  // Display at 380px wide, height proportional
  const displayW = 380;
  const displayH = Math.round((CANVAS_H / W) * displayW);
  return { url: canvas.toDataURL('image/png', 1.0), displayW, displayH };
}

export function buildHtml(data: DashboardData, sortedEpics: JiraEpic[], donutPng?: { url: string; displayW: number; displayH: number }): string {
  const meta = data.activeSprintMeta;
  const committedPts = meta?.committedPoints ?? 0;
  const completedPts = meta?.completedPoints ?? 0;
  const pctPts = committedPts > 0 ? Math.round((completedPts / committedPts) * 100) : 0;

  function endDateBadge() {
    if (!meta?.endDate) return '';
    const end = new Date(meta.endDate);
    const label = end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    return `<span style="background:#f0fdf4;color:#15803d;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600;">Ends ${label}</span>`;
  }

  function workItemsTable(items: JiraWorkItem[], showSpillover = false): string {
    if (items.length === 0) return '<p style="color:#9ca3af;text-align:center;padding:24px">No items</p>';
    return `
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#f9fafb;border-bottom:2px solid #e5e7eb;">
            <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.05em">ID</th>
            <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.05em">Title</th>
            <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.05em">Type</th>
            <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.05em">Status</th>
            <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.05em">Assignee</th>
            <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.05em">Priority</th>
            <th style="padding:10px 12px;text-align:center;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.05em">Pts</th>
            ${showSpillover ? '<th style="padding:10px 12px;text-align:center;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.05em">Carry Over</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${items.map((item, i) => `
            <tr style="border-bottom:1px solid #f3f4f6;background:${i % 2 === 0 ? '#fff' : '#fafafa'}">
              <td style="padding:9px 12px;font-family:monospace;color:#F26522;font-weight:600">${item.key}</td>
              <td style="padding:9px 12px;max-width:300px">
                <span style="font-weight:500;color:#111827">${item.isBlocked ? '🚫 ' : ''}${showSpillover && item.spillover ? '🔄 ' : ''}${item.summary}</span>
                ${item.epicSummary ? `<div style="font-size:11px;color:#9ca3af;margin-top:2px">${item.epicSummary}</div>` : ''}
              </td>
              <td style="padding:9px 12px;color:#6b7280">${item.issueType}</td>
              <td style="padding:9px 12px">
                <span style="background:${statusBg(item.status)};color:${statusFg(item.status)};padding:2px 10px;border-radius:999px;font-size:11px;font-weight:600">${item.status}</span>
              </td>
              <td style="padding:9px 12px;color:#374151;white-space:nowrap">${item.assignee}</td>
              <td style="padding:9px 12px">
                <span style="color:${priorityColor(item.priority)};font-weight:600;font-size:12px">${item.priority}</span>
              </td>
              <td style="padding:9px 12px;text-align:center;font-weight:700;color:#111827">${item.storyPoints || '—'}</td>
              ${showSpillover ? `<td style="padding:9px 12px;text-align:center">${item.spillover ? '<span style="background:#fef3c7;color:#b45309;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600">🔄 Carried Over</span>' : '<span style="color:#d1d5db">—</span>'}</td>` : ''}
            </tr>
          `).join('')}
        </tbody>
      </table>`;
  }

  function epicProgressBar(epic: JiraEpic): string {
    const p = pct(epic);
    const barColor = p === 100 ? '#16a34a' : p > 60 ? '#F26522' : p > 30 ? '#d97706' : '#dc2626';
    return `
      <div style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
          <span style="font-size:13px;font-weight:500;color:#111827;max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${epic.summary}">${epic.summary}</span>
          <span style="font-size:12px;font-weight:700;color:${barColor}">${p}%</span>
        </div>
        <div style="background:#f3f4f6;border-radius:999px;height:8px">
          <div style="background:${barColor};height:8px;border-radius:999px;width:${p}%"></div>
        </div>
        <div style="font-size:11px;color:#9ca3af;margin-top:3px">${p === 100 ? '✓ Complete' : `${epic.completedStories}/${epic.totalStories} stories`}</div>
      </div>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<title>${data.projectName} — Dashboard Snapshot</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:#f8f9fa; color:#111827; padding:32px; }
  .card { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:24px; margin-bottom:24px; box-shadow:0 1px 3px rgba(0,0,0,.06); }
  h1 { font-size:24px; font-weight:700; color:#111827; }
  h2 { font-size:15px; font-weight:700; color:#111827; margin-bottom:16px; }
  .badge { display:inline-flex;align-items:center;gap:4px;padding:3px 12px;border-radius:999px;font-size:12px;font-weight:600; }
  .meta { font-size:12px; color:#6b7280; margin-top:6px; }
  .pts-badge { background:#fff7ed;color:#F26522; }
  .grid2 { display:grid;grid-template-columns:1fr 2fr;gap:16px; }
  .overflow-x { overflow-x:auto; }
  .section-header { display:flex;align-items:center;gap:10px;margin-bottom:16px; border-bottom:1px solid #f3f4f6;padding-bottom:12px; }
  .icon { font-size:18px; }
  @media print { body { padding:16px; } }
</style>
</head>
<body>
  <!-- Greeting -->
  <p style="font-size:15px;color:#111827;margin-bottom:28px">Hello Everyone,<br/><br/>Please find the ${data.projectName} Jira Report - Dashboard View.</p>

  ${sortedEpics.length > 0 ? `
  <!-- Epic Progress -->
  <div class="card">
    <div class="section-header">
      <span class="icon">🎯</span>
      <h2 style="margin-bottom:0">Epic Progress</h2>
      <span style="margin-left:auto;font-size:12px;color:#9ca3af">${sortedEpics.length} epics</span>
    </div>
    <div class="grid2">
      <div>
        ${buildDonutSvg(sortedEpics, donutPng)}
      </div>
      <div>
        ${sortedEpics.map(epic => epicProgressBar(epic)).join('')}
      </div>
    </div>
  </div>` : ''}

  ${data.activeSprintItems.length > 0 ? `
  <!-- Active Sprint -->
  <div class="card">
    <div class="section-header">
      <span class="icon">⚡</span>
      <h2 style="margin-bottom:0">Active Sprint${data.activeSprintName ? ` — ${data.activeSprintName}` : ''}</h2>
      <div style="margin-left:auto;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        ${committedPts > 0 ? `<span class="badge pts-badge">${completedPts} / ${committedPts} pts (${pctPts}%)</span>` : ''}
        ${endDateBadge()}
        <span class="badge" style="background:#f3f4f6;color:#374151">${data.activeSprintItems.length} items</span>
        ${data.activeSprintItems.filter(i=>i.spillover).length > 0 ? `<span class="badge" style="background:#fef3c7;color:#b45309">🔄 ${data.activeSprintItems.filter(i=>i.spillover).length} carried over</span>` : ''}
      </div>
    </div>
    <div class="overflow-x">
      ${workItemsTable(data.activeSprintItems, true)}
    </div>
  </div>` : ''}

  ${data.nextSprintItems.length > 0 ? `
  <!-- Next Sprint -->
  <div class="card">
    <div class="section-header">
      <span class="icon">📋</span>
      <h2 style="margin-bottom:0">Next Sprint Backlog${data.nextSprintName ? ` — ${data.nextSprintName}` : ''}</h2>
      <span style="margin-left:auto;font-size:12px;color:#9ca3af">${data.nextSprintItems.length} items</span>
    </div>
    <div class="overflow-x">
      ${workItemsTable(data.nextSprintItems, false)}
    </div>
  </div>` : ''}

</body>
</html>`;
}

export default function ExportMenu({ dashboardRef, data, sortedEpics }: Props) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  async function handlePng() {
    setOpen(false);
    if (!dashboardRef.current) return;
    setExporting(true);
    try {
      const canvas = await html2canvas(dashboardRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#f8f9fa',
        logging: false,
        ignoreElements: (el) => el.classList.contains('no-export'),
      });
      const link = document.createElement('a');
      link.download = `${data.projectName.replace(/\s+/g, '_')}_dashboard_${new Date().toISOString().slice(0,10)}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setExporting(false);
    }
  }

  function handleHtml() {
    setOpen(false);
    const html = buildHtml(data, sortedEpics);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const link = document.createElement('a');
    link.download = `${data.projectName.replace(/\s+/g, '_')}_dashboard_${new Date().toISOString().slice(0,10)}.html`;
    link.href = URL.createObjectURL(blob);
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen(v => !v)}
        disabled={exporting}
        className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-60 shadow-sm"
        title="Export dashboard"
      >
        <span className={`material-symbols-outlined text-base ${exporting ? 'animate-spin' : ''}`}>
          {exporting ? 'autorenew' : 'download'}
        </span>
        Export
        <span className="material-symbols-outlined text-xs">arrow_drop_down</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg z-50 min-w-[160px] py-1">
          <button
            onClick={handlePng}
            className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <span className="material-symbols-outlined text-base text-gray-400">image</span>
            Save as PNG
          </button>
          <button
            onClick={handleHtml}
            className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <span className="material-symbols-outlined text-base text-gray-400">code</span>
            Save as HTML
          </button>
        </div>
      )}
    </div>
  );
}
