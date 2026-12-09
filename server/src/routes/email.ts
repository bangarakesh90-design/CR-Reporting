import { Router, Request, Response } from 'express';
import nodemailer from 'nodemailer';
import db from '../db/connection';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { requireProjectAccess } from '../middleware/projectAccess';
import { isEmail } from '../services/validate';
import { decrypt } from '../services/crypto';
import { fetchJiraDashboard, JiraEpic, JiraWorkItem, JiraSprintMeta } from '../services/jira';

const router = Router();

// ─── HTML Report Generator ────────────────────────────────────────────────────

function pct(epic: JiraEpic) {
  return epic.totalStories > 0 ? Math.round((epic.completedStories / epic.totalStories) * 100) : 0;
}

function statusBg(s: string) {
  const k = s.toLowerCase();
  if (k === 'done' || k === 'closed' || k === 'resolved') return '#dcfce7';
  if (k === 'in progress') return '#fff7ed';
  if (k === 'code review' || k === 'in review') return '#f3e8ff';
  return '#f3f4f6';
}
function statusFg(s: string) {
  const k = s.toLowerCase();
  if (k === 'done' || k === 'closed' || k === 'resolved') return '#15803d';
  if (k === 'in progress') return '#c2410c';
  if (k === 'code review' || k === 'in review') return '#7e22ce';
  return '#374151';
}
function priorityColor(p: string) {
  const k = p.toLowerCase();
  if (k.includes('1') || k === 'highest' || k === 'critical' || k.includes('stopper')) return '#dc2626';
  if (k.includes('2') || k === 'high') return '#ea580c';
  if (k.includes('3') || k === 'medium') return '#d97706';
  if (k.includes('4') || k === 'low') return '#2563eb';
  return '#6b7280';
}

function workItemsTable(items: JiraWorkItem[], showSpillover = false): string {
  if (items.length === 0) return '<p style="color:#9ca3af;text-align:center;padding:24px">No items</p>';
  return `
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead>
        <tr style="background:#f9fafb;border-bottom:2px solid #e5e7eb;">
          <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase">ID</th>
          <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase">Title</th>
          <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase">Type</th>
          <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase">Status</th>
          <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase">Assignee</th>
          <th style="padding:10px 12px;text-align:left;color:#6b7280;font-size:11px;text-transform:uppercase">Priority</th>
          <th style="padding:10px 12px;text-align:center;color:#6b7280;font-size:11px;text-transform:uppercase">Pts</th>
          ${showSpillover ? '<th style="padding:10px 12px;text-align:center;color:#6b7280;font-size:11px;text-transform:uppercase">Carry Over</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${items.map((item, i) => `
          <tr style="border-bottom:1px solid #f3f4f6;background:${i % 2 === 0 ? '#fff' : '#fafafa'}">
            <td style="padding:9px 12px;font-family:monospace;color:#F26522;font-weight:600">${esc(item.key)}</td>
            <td style="padding:9px 12px;max-width:300px">
              <span style="font-weight:500;color:#111827">${item.isBlocked ? '🚫 ' : ''}${showSpillover && item.spillover ? '&#x1F504; ' : ''}${esc(item.summary)}</span>
              ${item.epicSummary ? `<div style="font-size:11px;color:#9ca3af;margin-top:2px">${esc(item.epicSummary)}</div>` : ''}
            </td>
            <td style="padding:9px 12px;color:#6b7280">${esc(item.issueType)}</td>
            <td style="padding:9px 12px">
              <span style="background:${statusBg(item.status)};color:${statusFg(item.status)};padding:2px 10px;border-radius:999px;font-size:11px;font-weight:600">${esc(item.status)}</span>
            </td>
            <td style="padding:9px 12px;color:#374151;white-space:nowrap">${esc(item.assignee)}</td>
            <td style="padding:9px 12px;color:${priorityColor(item.priority)};font-weight:600;font-size:12px">${esc(item.priority)}</td>
            <td style="padding:9px 12px;text-align:center;font-weight:700;color:#111827">${item.storyPoints || '—'}</td>
            ${showSpillover ? `<td style="padding:9px 12px;text-align:center">${item.spillover ? '<span style="background:#fef3c7;color:#b45309;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600">&#x1F504; Carried Over</span>' : '<span style="color:#d1d5db">—</span>'}</td>` : ''}
          </tr>`).join('')}
      </tbody>
    </table>`;
}

function epicProgressBar(epic: JiraEpic): string {
  const p = pct(epic);
  const color = p === 100 ? '#16a34a' : p > 60 ? '#F26522' : p > 30 ? '#d97706' : '#dc2626';
  return `
    <div style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <span style="font-size:13px;font-weight:500;color:#111827;max-width:75%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(epic.summary)}</span>
        <span style="font-size:12px;font-weight:700;color:${color}">${p}%</span>
      </div>
      <div style="background:#f3f4f6;border-radius:999px;height:8px">
        <div style="background:${color};height:8px;border-radius:999px;width:${p}%"></div>
      </div>
      <div style="font-size:11px;color:#9ca3af;margin-top:3px">${p === 100 ? '✓ Complete' : `${epic.completedStories}/${epic.totalStories} stories`}</div>
    </div>`;
}

export function buildHtmlReport(
  projectName: string,
  lastRefreshed: string | null,
  epics: JiraEpic[],
  activeSprintName: string | null,
  nextSprintName: string | null,
  activeSprintItems: JiraWorkItem[],
  nextSprintItems: JiraWorkItem[],
  activeSprintMeta: JiraSprintMeta | null
): string {
  const committedPts = activeSprintMeta?.committedPoints ?? 0;
  const completedPts = activeSprintMeta?.completedPoints ?? 0;
  const pctPts = committedPts > 0 ? Math.round((completedPts / committedPts) * 100) : 0;

  const endDateBadge = activeSprintMeta?.endDate
    ? `<span style="background:#f0fdf4;color:#15803d;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600">
        Ends ${new Date(activeSprintMeta.endDate).toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' })}
       </span>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<title>${esc(projectName)} — Dashboard Report</title>
<style>
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:#f8f9fa; color:#111827; padding:32px; }
  .card { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:24px; margin-bottom:24px; box-shadow:0 1px 3px rgba(0,0,0,.06); }
  h2 { font-size:15px; font-weight:700; color:#111827; }
  .section-header { display:flex; align-items:center; gap:10px; margin-bottom:16px; border-bottom:1px solid #f3f4f6; padding-bottom:12px; flex-wrap:wrap; }
  .overflow-x { overflow-x:auto; }
  .badge { display:inline-flex; align-items:center; gap:4px; padding:3px 12px; border-radius:999px; font-size:12px; font-weight:600; }
</style>
</head>
<body>
  <div style="margin-bottom:28px;display:flex;justify-content:space-between;align-items:flex-start">
    <div>
      <h1 style="font-size:24px;font-weight:700;color:#111827">${esc(projectName)}</h1>
      <p style="font-size:12px;color:#6b7280;margin-top:4px">Dashboard Report • Generated ${new Date().toLocaleString()}</p>
      ${lastRefreshed ? `<p style="font-size:12px;color:#6b7280">Jira data refreshed: ${new Date(lastRefreshed).toLocaleString()}</p>` : ''}
    </div>
    <p style="font-size:12px;color:#F26522;font-weight:700">CR-Reporting</p>
  </div>

  ${epics.length > 0 ? `
  <div class="card">
    <div class="section-header">
      <span>🎯</span>
      <h2>Epic Progress</h2>
      <span style="margin-left:auto;font-size:12px;color:#9ca3af">${epics.length} epics</span>
    </div>
    ${epics.map(e => epicProgressBar(e)).join('')}
  </div>` : ''}

  ${activeSprintItems.length > 0 ? `
  <div class="card">
    <div class="section-header">
      <span>⚡</span>
      <h2>Active Sprint${activeSprintName ? ` — ${esc(activeSprintName)}` : ''}</h2>
      <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
        ${committedPts > 0 ? `<span class="badge" style="background:#fff7ed;color:#F26522">${completedPts} / ${committedPts} pts (${pctPts}%)</span>` : ''}
        ${endDateBadge}
        <span class="badge" style="background:#f3f4f6;color:#374151">${activeSprintItems.length} items</span>
        ${activeSprintItems.filter(i=>i.spillover).length > 0 ? `<span class="badge" style="background:#fef3c7;color:#b45309">&#x1F504; ${activeSprintItems.filter(i=>i.spillover).length} carried over</span>` : ''}
      </div>
    </div>
    <div class="overflow-x">${workItemsTable(activeSprintItems, true)}</div>
  </div>` : ''}

  ${nextSprintItems.length > 0 ? `
  <div class="card">
    <div class="section-header">
      <span>📋</span>
      <h2>Next Sprint Backlog${nextSprintName ? ` — ${esc(nextSprintName)}` : ''}</h2>
      <span style="margin-left:auto;font-size:12px;color:#9ca3af">${nextSprintItems.length} items</span>
    </div>
    <div class="overflow-x">${workItemsTable(nextSprintItems, false)}</div>
  </div>` : ''}

  <p style="text-align:center;font-size:11px;color:#d1d5db;margin-top:16px">CR-Reporting • ${new Date().toLocaleString()}</p>
</body>
</html>`;
}

// ─── Email Route ──────────────────────────────────────────────────────────────

function esc(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getTransporter() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;
  return nodemailer.createTransport({
    host,
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user, pass },
  });
}

// POST /api/projects/:id/email-report
router.post('/:id/email-report', requireAuth, requireRole('superuser', 'admin'), requireProjectAccess, async (req: Request, res: Response): Promise<void> => {
  const projectId = Number(req.params.id);
  const { to } = req.body as { to?: string };

  if (!isEmail(to)) {
    res.status(400).json({ error: 'A single valid recipient email is required' });
    return;
  }
  // Optional allow-list so the report cannot be sent to arbitrary outside addresses.
  const allowedDomains = (process.env.EMAIL_ALLOWED_DOMAINS || '').split(',').map(d => d.trim().toLowerCase()).filter(Boolean);
  if (allowedDomains.length > 0 && !allowedDomains.includes(to.split('@').pop()!.toLowerCase())) {
    res.status(400).json({ error: 'Recipient domain is not allowed' });
    return;
  }

  const transporter = getTransporter();
  if (!transporter) {
    res.status(503).json({
      error: 'SMTP not configured. Set SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_PORT in server/.env'
    });
    return;
  }

  const project = db.prepare(
    'SELECT id, name, jira_base_url, jira_project_key, jira_token, jira_email, last_sync_at FROM projects WHERE id = ?'
  ).get(projectId) as {
    id: number; name: string; jira_base_url: string;
    jira_project_key: string; jira_token: string; jira_email: string; last_sync_at: string | null;
  } | undefined;

  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  try {
    const token = decrypt(project.jira_token);
    let dashData;

    // Try cached data first to avoid an unnecessary Jira call
    const today = new Date().toISOString().slice(0, 10);
    const cached = db.prepare(
      'SELECT data FROM jira_cache WHERE project_id = ? AND cache_date = ?'
    ).get(projectId, today) as { data: string } | undefined;

    if (cached) {
      dashData = JSON.parse(cached.data);
    } else if (project.jira_base_url && project.jira_project_key && token) {
      dashData = await fetchJiraDashboard(project.jira_base_url, project.jira_project_key, token, project.jira_email);
    } else {
      res.status(400).json({ error: 'Project not configured with Jira credentials' });
      return;
    }

    const html = buildHtmlReport(
      project.name,
      project.last_sync_at,
      dashData.epics,
      dashData.activeSprintName,
      dashData.nextSprintName,
      dashData.activeSprintItems,
      dashData.nextSprintItems,
      dashData.activeSprintMeta
    );

    const from = process.env.SMTP_FROM || process.env.SMTP_USER;
    await transporter.sendMail({
      from,
      to,
      subject: `${project.name} — Sprint Dashboard Report (${new Date().toLocaleDateString()})`,
      html,
    });

    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to send email';
    res.status(502).json({ error: msg });
  }
});

export default router;
