import { useState } from 'react';
import type { DashboardData, JiraWorkItem } from '../../types';

interface Props {
  data: DashboardData;
}

interface EtaReportRow {
  section: string;
  key: string;
  summary: string;
  assignee: string;
  status: string;
  eta: string;
  overdue: boolean;
}

function getTodayYmd(): string {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatEta(value: string): string {
  if (!value) return '-';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function buildRows(data: DashboardData): EtaReportRow[] {
  const sections: Array<{ label: string; items: JiraWorkItem[] }> = [
    { label: 'Active Sprint', items: data.activeSprintItems },
    { label: 'Kanban', items: data.kanbanItems || [] },
    { label: 'Next Sprint', items: data.nextSprintItems },
  ];

  const today = getTodayYmd();
  const rows: EtaReportRow[] = [];

  for (const section of sections) {
    for (const item of section.items) {
      const eta = data.etaByItemId[item.id];
      if (!eta) continue;
      rows.push({
        section: section.label,
        key: item.key,
        summary: item.summary,
        assignee: item.assignee,
        status: item.status,
        eta,
        overdue: eta < today,
      });
    }
  }

  return rows.sort((a, b) => a.eta.localeCompare(b.eta) || a.key.localeCompare(b.key));
}

async function generateEtaReportPng(projectName: string, rows: EtaReportRow[]): Promise<string> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');

  const scale = Math.max(2, Math.min(window.devicePixelRatio || 2, 3));
  const width = 1600;
  const padding = 40;
  const headerHeight = 118;
  const tableHeaderHeight = 42;
  const rowHeight = 34;
  const footerHeight = 28;
  const bodyRows = Math.max(rows.length, 1);
  const height = headerHeight + tableHeaderHeight + bodyRows * rowHeight + footerHeight + padding;

  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);

  ctx.fillStyle = '#f4f4f4';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(20, 20, width - 40, height - 40);
  ctx.strokeStyle = '#e0e0e0';
  ctx.lineWidth = 1;
  ctx.strokeRect(20.5, 20.5, width - 41, height - 41);

  ctx.fillStyle = '#161616';
  ctx.font = '700 30px Segoe UI';
  ctx.fillText(`${projectName} ETA Report`, padding, 64);

  ctx.fillStyle = '#525252';
  ctx.font = '14px Segoe UI';
  ctx.fillText(`Generated on ${new Date().toLocaleString('en-GB')}`, padding, 90);

  ctx.fillStyle = '#6f6f6f';
  ctx.fillText(rows.length === 1 ? '1 ticket with ETA' : `${rows.length} tickets with ETA`, padding, 112);

  const columns = [
    { label: 'Section', x: padding, width: 180 },
    { label: 'Ticket', x: 220, width: 120 },
    { label: 'Title', x: 340, width: 620 },
    { label: 'Assignee', x: 960, width: 180 },
    { label: 'Status', x: 1140, width: 180 },
    { label: 'ETA', x: 1320, width: 160 },
  ];

  const top = 140;
  ctx.fillStyle = '#f4f4f4';
  ctx.fillRect(padding, top, width - (padding * 2), tableHeaderHeight);
  ctx.strokeStyle = '#e0e0e0';
  ctx.strokeRect(padding + 0.5, top + 0.5, width - (padding * 2) - 1, tableHeaderHeight);

  ctx.font = '600 12px Segoe UI';
  ctx.fillStyle = '#525252';
  for (const col of columns) {
    ctx.fillText(col.label.toUpperCase(), col.x, top + 26);
  }

  const drawText = (text: string, x: number, y: number, maxWidth: number, color = '#161616', font = '13px Segoe UI') => {
    ctx.font = font;
    ctx.fillStyle = color;
    let value = text || '-';
    if (ctx.measureText(value).width > maxWidth) {
      while (value.length > 0 && ctx.measureText(`${value}...`).width > maxWidth) value = value.slice(0, -1);
      value = `${value}...`;
    }
    ctx.fillText(value, x, y);
  };

  if (rows.length === 0) {
    drawText('No tickets with ETA found on this dashboard.', padding, top + tableHeaderHeight + 26, 800, '#525252', '14px Segoe UI');
  } else {
    rows.forEach((row, index) => {
      const y = top + tableHeaderHeight + (index * rowHeight);
      ctx.fillStyle = row.overdue ? 'rgba(218,30,40,0.06)' : index % 2 === 0 ? '#ffffff' : '#fcfcfc';
      ctx.fillRect(padding, y, width - (padding * 2), rowHeight);
      ctx.strokeStyle = '#f0f0f0';
      ctx.beginPath();
      ctx.moveTo(padding, y + rowHeight + 0.5);
      ctx.lineTo(width - padding, y + rowHeight + 0.5);
      ctx.stroke();

      drawText(row.section, columns[0].x, y + 22, columns[0].width, '#525252');
      drawText(row.key, columns[1].x, y + 22, columns[1].width, '#0f62fe', '600 13px Consolas');
      drawText(row.summary, columns[2].x, y + 22, columns[2].width, '#161616');
      drawText(row.assignee, columns[3].x, y + 22, columns[3].width, '#525252');
      drawText(row.status, columns[4].x, y + 22, columns[4].width, '#525252');
      drawText(formatEta(row.eta), columns[5].x, y + 22, columns[5].width, row.overdue ? '#a2191f' : '#161616', row.overdue ? '700 13px Segoe UI' : '13px Segoe UI');
    });
  }

  ctx.fillStyle = '#6f6f6f';
  ctx.font = '12px Segoe UI';
  ctx.fillText('Overdue ETA values are highlighted in red.', padding, height - 28);

  return canvas.toDataURL('image/png', 1);
}

export default function EtaReportButton({ data }: Props) {
  const [exporting, setExporting] = useState(false);

  async function handleDownload() {
    setExporting(true);
    try {
      const rows = buildRows(data);
      const pngUrl = await generateEtaReportPng(data.projectName, rows);
      const link = document.createElement('a');
      link.download = `${data.projectName.replace(/\s+/g, '_')}_eta_report_${new Date().toISOString().slice(0, 10)}.png`;
      link.href = pngUrl;
      link.click();
    } finally {
      setExporting(false);
    }
  }

  return (
    <button
      onClick={handleDownload}
      disabled={exporting}
      className="flex items-center gap-2 px-4 text-sm font-normal transition-colors"
      style={{ minHeight: '40px', background: '#ffffff', border: '1px solid #e0e0e0', color: '#161616', borderRadius: 0, opacity: exporting ? 0.7 : 1 }}
      onMouseEnter={e => { if (!exporting) e.currentTarget.style.background = '#f4f4f4'; }}
      onMouseLeave={e => { if (!exporting) e.currentTarget.style.background = '#ffffff'; }}
      title="Download ETA report as PNG"
    >
      <span className={`material-symbols-outlined text-base ${exporting ? 'animate-spin' : ''}`}>
        {exporting ? 'autorenew' : 'event_note'}
      </span>
      ETA Report
    </button>
  );
}