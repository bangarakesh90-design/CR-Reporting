import { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import type { DailyReportData } from '../../api';

interface RiskRow    { risk: string; impact: string; mitigation: string }
interface SupportRow { decision: string; owner: string; requiredBy: string }

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function getRemainingWeekdays(dateStr: string): { date: string; dayName: string; shortDate: string; isToday: boolean; isPast: boolean; isFuture: boolean }[] {
  const result: { date: string; dayName: string; shortDate: string; isToday: boolean; isPast: boolean; isFuture: boolean }[] = [];
  const reference = new Date(dateStr + 'T12:00:00');
  const referenceDate = reference.toISOString().slice(0, 10);
  const monday = new Date(reference);
  const day = monday.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  monday.setDate(monday.getDate() + diffToMonday);

  for (let i = 0; i < 5; i++) {
    const cur = new Date(monday);
    cur.setDate(monday.getDate() + i);
    const ds = cur.toISOString().slice(0, 10);
    result.push({
      date: ds,
      dayName: DAY_NAMES[cur.getDay()],
      shortDate: `${cur.getMonth() + 1}/${cur.getDate()}`,
      isToday: ds === referenceDate,
      isPast: ds < referenceDate,
      isFuture: ds > referenceDate,
    });
  }

  return result;
}

interface Props {
  data: DailyReportData;
  onClose: () => void;
}

function buildUnavailableMap(
  teamMembers: string[],
  weekDays: Array<{ date: string; dayName: string }>,
  configuredAvailability: Record<string, Record<string, boolean>> | undefined
): Record<string, Record<string, boolean>> {
  const result: Record<string, Record<string, boolean>> = {};
  for (const member of teamMembers) {
    result[member] = {};
    for (const day of weekDays) {
      result[member][day.date] = !!configuredAvailability?.[member]?.[day.dayName];
    }
  }
  return result;
}

const STATUS_DOT: Record<string, { bg: string; color: string; label: string }> = {
  green: { bg: 'rgba(36,161,72,0.12)', color: '#24a148', label: '● Green' },
  amber: { bg: 'rgba(241,194,27,0.15)', color: '#b28400', label: '● Amber' },
  red:   { bg: 'rgba(218,30,40,0.12)',  color: '#da1e28', label: '● Red'   },
};

const SECTIONS = [
  { n: 1,  label: 'Executive Summary'  },
  { n: 2,  label: 'Kanban Snapshot'    },
  { n: 3,  label: 'Completed Yesterday'},
  { n: 4,  label: 'Work in Progress'   },
  { n: 5,  label: 'Blockers'           },
  { n: 6,  label: 'Aging Items'        },
  { n: 7,  label: 'WIP Status'         },
  { n: 8,  label: 'QA / Defects'       },
  { n: 9,  label: 'Risks / Concerns'   },
  { n: 10, label: 'Support Needed'     },
  { n: 11, label: 'Team Availability'  },
];

function SectionHeader({ n, title }: { n: number; title: string }) {
  return (
    <div className="flex items-center gap-2 mb-3" style={{ borderBottom: '2px solid #0f62fe', paddingBottom: 6 }}>
      <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 11, fontWeight: 700, color: '#0f62fe', minWidth: 24 }}>{n}.</span>
      <h2 style={{ fontSize: 13, fontWeight: 600, color: '#161616', letterSpacing: '0.04em', textTransform: 'uppercase' }}>{title}</h2>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex gap-2 py-1" style={{ borderBottom: '1px solid #f4f4f4' }}>
      <span style={{ minWidth: 160, fontSize: 12, color: '#525252', flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 12, color: '#161616', fontFamily: mono ? 'IBM Plex Mono, monospace' : undefined }}>{value}</span>
    </div>
  );
}

function Placeholder({ text }: { text: string }) {
  return <span style={{ fontSize: 12, color: '#a8a8a8', fontStyle: 'italic' }}>{text}</span>;
}

function TicketRow({ item, extraCols }: { item: { key: string; summary: string; assignee: string; [k: string]: unknown }; extraCols?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-1.5" style={{ borderBottom: '1px solid #f4f4f4' }}>
      <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 11, color: 'var(--interactive)', flexShrink: 0, minWidth: 90 }}>{item.key}</span>
      <span style={{ fontSize: 12, color: '#161616', flex: 1 }}>{item.summary}</span>
      <span style={{ fontSize: 12, color: '#525252', flexShrink: 0, minWidth: 120, textAlign: 'right' }}>{item.assignee}</span>
      {extraCols}
    </div>
  );
}

export default function DailyReportModal({ data, onClose }: Props) {
  const contentRef = useRef<HTMLDivElement>(null);
  const dot = STATUS_DOT[data.overallStatus];

  const weekDays = useMemo(() => getRemainingWeekdays(data.date), [data.date]);
  const [unavailableMap, setUnavailableMap] = useState<Record<string, Record<string, boolean>>>(() => buildUnavailableMap(data.teamMembers, weekDays, data.configuredAvailability));

  useEffect(() => {
    setUnavailableMap(buildUnavailableMap(data.teamMembers, weekDays, data.configuredAvailability));
  }, [data, weekDays]);

  function toggleUnavailable(member: string, dateStr: string) {
    setUnavailableMap(prev => {
      const m = { ...(prev[member] || {}) };
      m[dateStr] = !m[dateStr];
      return { ...prev, [member]: m };
    });
  }

  const [risks, setRisks] = useState<RiskRow[]>([{ risk: '', impact: '', mitigation: '' }]);
  const [supports, setSupports] = useState<SupportRow[]>([{ decision: '', owner: '', requiredBy: '' }]);
  const [printMenuOpen, setPrintMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const printMenuRef = useRef<HTMLDivElement>(null);
  const [hiddenSections, setHiddenSections] = useState<Set<number>>(new Set());

  // Compute sequential display numbers for only the visible sections
  const sn = useMemo(() => {
    let counter = 0;
    const map: Record<number, number> = {};
    for (const id of [1,2,3,4,5,6,7,8,9,10,11]) {
      if (!hiddenSections.has(id)) { counter++; map[id] = counter; }
    }
    return map;
  }, [hiddenSections]);

  function toggleSection(n: number) {
    setHiddenSections(prev => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n); else next.add(n);
      return next;
    });
  }

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  // Close print dropdown on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (printMenuRef.current && !printMenuRef.current.contains(e.target as Node)) setPrintMenuOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // --- Risk row helpers ---
  function updateRisk(i: number, field: keyof RiskRow, val: string) {
    setRisks(prev => prev.map((r, idx) => idx === i ? { ...r, [field]: val } : r));
  }
  function addRisk() {
    setRisks(prev => [...prev, { risk: '', impact: '', mitigation: '' }]);
  }
  function removeRisk(i: number) {
    setRisks(prev => prev.length === 1 ? prev : prev.filter((_, idx) => idx !== i));
  }

  // --- Support row helpers ---
  function updateSupport(i: number, field: keyof SupportRow, val: string) {
    setSupports(prev => prev.map((r, idx) => idx === i ? { ...r, [field]: val } : r));
  }
  function addSupport() {
    setSupports(prev => [...prev, { decision: '', owner: '', requiredBy: '' }]);
  }
  function removeSupport(i: number) {
    setSupports(prev => prev.length === 1 ? prev : prev.filter((_, idx) => idx !== i));
  }

  // --- PNG export ---
  async function handleExportPng() {
    setPrintMenuOpen(false);
    if (!contentRef.current) return;
    setExporting(true);
    // Hide no-export elements before capture
    const noExport = contentRef.current.querySelectorAll<HTMLElement>('.daily-report-no-export');
    noExport.forEach(el => { el.style.display = 'none'; });
    try {
      const canvas = await html2canvas(contentRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });
      const link = document.createElement('a');
      link.download = `${data.projectName.replace(/\s+/g, '_')}_daily_report_${new Date().toISOString().slice(0, 10)}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      noExport.forEach(el => { el.style.display = ''; });
      setExporting(false);
    }
  }

  // --- PDF export ---
  async function handleExportPdf() {
    setPrintMenuOpen(false);
    if (!contentRef.current) return;
    setExporting(true);
    // Hide no-export elements before capture
    const noExportPdf = contentRef.current.querySelectorAll<HTMLElement>('.daily-report-no-export');
    noExportPdf.forEach(el => { el.style.display = 'none'; });
    try {
      const canvas = await html2canvas(contentRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgW = canvas.width;
      const imgH = canvas.height;
      const ratio = pageW / imgW;
      const scaledH = imgH * ratio;
      let yOffset = 0;
      while (yOffset < scaledH) {
        if (yOffset > 0) pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, -yOffset, pageW, scaledH);
        yOffset += pageH;
      }
      pdf.save(`${data.projectName.replace(/\s+/g, '_')}_daily_report_${new Date().toISOString().slice(0, 10)}.pdf`);
    } finally {
      noExportPdf.forEach(el => { el.style.display = ''; });
      setExporting(false);
    }
  }

  function handleCopy() {
    const lines: string[] = [];
    lines.push(`DAILY STATUS REPORT – ${data.projectName}`);
    lines.push(`Date: ${data.dateDisplay}`);
    lines.push(`Prepared By: ${data.preparedBy}`);
    lines.push('');

    lines.push('1. EXECUTIVE SUMMARY');
    lines.push(`- Overall Status: ${data.overallLabel} — ${data.overallNote}`);
    lines.push(`- Key Progress: ${data.completedYesterday.length} ticket(s) completed yesterday`);
    lines.push(`- Key Blocker: ${data.blockers[0] ? `${data.blockers[0].key} – ${data.blockers[0].summary}` : 'None'}`);
    lines.push(`- Management Attention Required: ${data.blockers.length > 0 ? `${data.blockers.length} active blocker(s)` : 'None'}`);
    lines.push('');

    lines.push('2. KANBAN BOARD SNAPSHOT');
    for (const s of data.kanbanSnapshot) lines.push(`- ${s.status}: ${s.count}`);
    lines.push('');

    lines.push('3. COMPLETED YESTERDAY');
    if (data.completedYesterday.length === 0) lines.push('- No tickets completed yesterday');
    for (const t of data.completedYesterday) lines.push(`- ${t.key} – ${t.summary} – ${t.assignee} – ${t.status}`);
    lines.push('');

    lines.push('4. WORK IN PROGRESS');
    if (data.inProgressToday.length === 0) lines.push('- No items currently in progress');
    for (const t of data.inProgressToday) lines.push(`- ${t.key} – ${t.summary} – ${t.assignee} – ${t.status || 'In Progress'}`);
    lines.push('');

    lines.push('5. BLOCKERS / DEPENDENCIES');
    if (data.blockers.length === 0) lines.push('- No blockers');
    for (const t of data.blockers) lines.push(`- ${t.key} – ${t.summary} – ${t.assignee} – [Action Required]`);
    lines.push('');

    lines.push('6. AGING ITEMS');
    if (data.agingItems.length === 0) lines.push('- No aging items');
    for (const t of data.agingItems) lines.push(`- ${t.key} – ${t.status} – ${t.daysInStatus}d – ${t.summary} – ${t.assignee}`);
    lines.push('');

    lines.push('7. WIP STATUS');
    lines.push(`- In Review: ${data.wip.codeReview}`);
    lines.push(`- In Progress: ${data.wip.development}`);
    lines.push(`- Testing: ${data.wip.qa}`);
    lines.push(`- Acceptance Testing: ${data.wip.uat}`);
    lines.push('');

    lines.push('8. QA / DEFECT STATUS');
    lines.push('- New Defects: [To be filled]');
    lines.push('- Fixed Defects: [To be filled]');
    lines.push('- Open Defects: [To be filled]');
    lines.push('- Automation Progress: [To be filled]');
    lines.push('- Test Execution: [To be filled]');
    lines.push('');

    lines.push('9. RISKS / CONCERNS');
    if (risks.every(r => !r.risk && !r.impact && !r.mitigation)) {
      lines.push('- [Risk] – [Impact] – [Mitigation]');
    } else {
      for (const r of risks) lines.push(`- ${r.risk || '[Risk]'} – ${r.impact || '[Impact]'} – ${r.mitigation || '[Mitigation]'}`);
    }
    lines.push('');

    lines.push('10. SUPPORT NEEDED');
    if (supports.every(s => !s.decision && !s.owner && !s.requiredBy)) {
      lines.push('- [Decision / Help Needed] – [Owner] – [Required By]');
    } else {
      for (const s of supports) lines.push(`- ${s.decision || '[Decision/Help]'} – ${s.owner || '[Owner]'} – ${s.requiredBy || '[Required By]'}`);
    }
    lines.push('');

    lines.push('11. TEAM AVAILABILITY');
    if (data.teamMembers.length === 0) {
      lines.push('- [To be filled]');
    } else {
      // Header row
      lines.push(['MEMBER', ...weekDays.map(d => `${d.dayName} ${d.shortDate}`)].join(' | '));
      for (const name of data.teamMembers) {
        const cells = weekDays.map(d => (unavailableMap[name]?.[d.date] ? 'Unavailable' : 'Available'));
        lines.push([name, ...cells].join(' | '));
      }
    }

    navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
  }

  return (
    <>
      {/* Print styles injected via a <style> tag */}
      <style>{`
        @media print {
          body > *:not(.daily-report-print-root) { display: none !important; }
          .daily-report-print-root { position: static !important; overflow: visible !important; background: white !important; }
          .daily-report-no-print { display: none !important; }
          .daily-report-content { max-height: none !important; overflow: visible !important; box-shadow: none !important; border: none !important; }
        }
      `}</style>

      {/* Overlay */}
      <div
        className="daily-report-print-root"
        style={{
          position: 'fixed', inset: 0, zIndex: 9000,
          background: 'rgba(0,0,0,0.6)',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
          padding: '24px 16px', overflowY: 'auto',
        }}
        onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      >
        {/* Panel */}
        <div
          className="daily-report-content"
          style={{
            background: '#ffffff', width: '100%', maxWidth: 900,
            border: '1px solid #e0e0e0', borderRadius: 0,
            boxShadow: '0 8px 32px rgba(0,0,0,0.24)',
            maxHeight: 'calc(100vh - 48px)', overflowY: 'auto',
          }}
        >
          {/* Modal header bar */}
          <div
            className="daily-report-no-print flex items-center justify-between px-6 py-4 sticky top-0 z-10"
            style={{ background: '#161616', borderBottom: '1px solid #393939' }}
          >
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-base" style={{ color: 'var(--interactive)' }}>description</span>
              <span style={{ color: '#f4f4f4', fontSize: 14, fontWeight: 500 }}>Daily Status Report</span>
              <span style={{ color: '#6f6f6f', fontSize: 12 }}>· {data.projectName} · {data.dateDisplay}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopy}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 12px', fontSize: 12, background: 'transparent', color: '#c6c6c6', border: '1px solid #525252', borderRadius: 0, cursor: 'pointer' }}
              >
                <span className="material-symbols-outlined text-sm">content_copy</span>
                Copy Text
              </button>
              {/* Print dropdown */}
              <div ref={printMenuRef} style={{ position: 'relative' }}>
                <button
                  onClick={() => setPrintMenuOpen(v => !v)}
                  disabled={exporting}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 12px', fontSize: 12, background: 'var(--interactive)', color: '#ffffff', border: 'none', borderRadius: 0, cursor: 'pointer', opacity: exporting ? 0.6 : 1 }}
                >
                  <span className="material-symbols-outlined text-sm">{exporting ? 'autorenew' : 'print'}</span>
                  Print
                  <span className="material-symbols-outlined" style={{ fontSize: 14 }}>arrow_drop_down</span>
                </button>
                {printMenuOpen && (
                  <div style={{
                    position: 'absolute', right: 0, top: '100%', marginTop: 2,
                    background: '#ffffff', border: '1px solid #e0e0e0',
                    boxShadow: '0 4px 16px rgba(0,0,0,0.18)', zIndex: 100, minWidth: 160,
                  }}>
                    <button
                      onClick={handleExportPng}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', fontSize: 13, color: '#161616', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                      onMouseEnter={e => (e.currentTarget.style.background = '#f4f4f4')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <span className="material-symbols-outlined text-sm" style={{ color: '#525252' }}>image</span>
                      Save as PNG
                    </button>
                    <button
                      onClick={handleExportPdf}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', fontSize: 13, color: '#161616', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}
                      onMouseEnter={e => (e.currentTarget.style.background = '#f4f4f4')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                      <span className="material-symbols-outlined text-sm" style={{ color: '#525252' }}>picture_as_pdf</span>
                      Save as PDF
                    </button>
                  </div>
                )}
              </div>
              <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#c6c6c6', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center' }}>
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
          </div>

          {/* Section visibility toggles — not captured in exports */}
          <div className="daily-report-no-print" style={{ background: '#f4f4f4', borderBottom: '1px solid #e0e0e0', padding: '8px 16px' }}>
            <div className="flex items-center gap-2 flex-wrap">
              <span style={{ fontSize: 11, color: '#525252', fontWeight: 600, flexShrink: 0, marginRight: 4 }}>Sections:</span>
              {SECTIONS.map(s => {
                const hidden = hiddenSections.has(s.n);
                return (
                  <button
                    key={s.n}
                    onClick={() => toggleSection(s.n)}
                    title={hidden ? `Show section ${s.n}` : `Hide section ${s.n}`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 3,
                      padding: '2px 8px', fontSize: 11, cursor: 'pointer', borderRadius: 2,
                      border: `1px solid ${hidden ? '#c6c6c6' : '#0f62fe'}`,
                      background: hidden ? '#e0e0e0' : 'rgba(15,98,254,0.08)',
                      color: hidden ? '#a8a8a8' : '#0f62fe',
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 12 }}>
                      {hidden ? 'visibility_off' : 'visibility'}
                    </span>
                    <span style={{ textDecoration: hidden ? 'line-through' : 'none' }}>{s.n}. {s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Report body */}
          <div ref={contentRef} style={{ padding: '32px 40px' }}>

            {/* Report title */}
            <div style={{ borderBottom: '3px solid #0f62fe', paddingBottom: 16, marginBottom: 24 }}>
              <h1 style={{ fontSize: 20, fontWeight: 600, color: '#161616', marginBottom: 6 }}>
                Daily Status Report – {data.projectName}
              </h1>
              <div className="flex flex-wrap gap-6" style={{ fontSize: 13, color: '#525252' }}>
                <span><strong style={{ color: '#161616' }}>Date:</strong> {data.dateDisplay}</span>
                <span><strong style={{ color: '#161616' }}>Prepared By:</strong> {data.preparedBy}</span>
                <span><strong style={{ color: '#161616' }}>Total Open Items:</strong> {data.totalOpenItems}</span>
              </div>
            </div>

            {/* 1. Executive Summary */}
            <div className="mb-6" style={{ display: hiddenSections.has(1) ? 'none' : undefined }}>
              <SectionHeader n={sn[1]} title="Executive Summary" />
              <Row label="Overall Status:"
                value={
                  <span style={{ background: dot.bg, color: dot.color, padding: '2px 10px', fontWeight: 600, fontSize: 12 }}>
                    {dot.label}
                  </span>
                }
              />
              <Row label="Key Progress:"
                value={data.completedYesterday.length > 0
                  ? `${data.completedYesterday.length} ticket(s) completed — ${data.completedYesterday.slice(0, 3).map(t => t.key).join(', ')}${data.completedYesterday.length > 3 ? '…' : ''}`
                  : 'No completions recorded for yesterday'}
              />
              <Row label="Key Blocker:"
                value={data.blockers[0] ? `${data.blockers[0].key} – ${data.blockers[0].summary}` : 'None'}
              />
              <Row label="Management Attention:"
                value={data.blockers.length > 0
                  ? <span style={{ color: '#da1e28', fontWeight: 500 }}>{data.blockers.length} active blocker(s) require resolution</span>
                  : <span style={{ color: '#24a148' }}>No escalations needed</span>
                }
              />
              <Row label="Overall Note:" value={data.overallNote} />
            </div>

            {/* 2. Kanban Board Snapshot */}
            <div className="mb-6" style={{ display: hiddenSections.has(2) ? 'none' : undefined }}>
              <SectionHeader n={sn[2]} title="Kanban Board Snapshot" />
              {data.kanbanSnapshot.length === 0 ? (
                <p style={{ fontSize: 12, color: '#a8a8a8', fontStyle: 'italic' }}>No cached data available — refresh the Dashboard first.</p>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {data.kanbanSnapshot.map(s => (
                    <div key={s.status} style={{ background: '#f4f4f4', border: '1px solid #e0e0e0', padding: '8px 14px', minWidth: 100 }}>
                      <p style={{ fontSize: 11, color: '#525252', marginBottom: 2 }}>{s.status}</p>
                      <p style={{ fontSize: 22, fontWeight: 300, color: '#161616' }}>{s.count}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3. Completed Yesterday */}
            <div className="mb-6" style={{ display: hiddenSections.has(3) ? 'none' : undefined }}>
              <SectionHeader n={sn[3]} title={`Completed Yesterday (${data.yesterday})`} />
              {data.completedYesterday.length === 0 ? (
                <p style={{ fontSize: 12, color: '#a8a8a8', fontStyle: 'italic' }}>No tickets resolved on {data.yesterday}</p>
              ) : (
                <>
                  <div className="flex gap-3 py-1 mb-1" style={{ borderBottom: '1px solid #e0e0e0' }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 90 }}>TICKET</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', flex: 1 }}>SUMMARY</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 120, textAlign: 'right' }}>OWNER</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 80, textAlign: 'right' }}>STATUS</span>
                  </div>
                  {data.completedYesterday.map(t => (
                    <div key={t.key} className="flex items-start gap-3 py-1.5" style={{ borderBottom: '1px solid #f4f4f4' }}>
                      <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 11, color: 'var(--interactive)', flexShrink: 0, minWidth: 90 }}>{t.key}</span>
                      <span style={{ fontSize: 12, color: '#161616', flex: 1 }}>{t.summary}</span>
                      <span style={{ fontSize: 12, color: '#525252', flexShrink: 0, minWidth: 120, textAlign: 'right' }}>{t.assignee}</span>
                      <span style={{ fontSize: 11, color: '#24a148', flexShrink: 0, minWidth: 80, textAlign: 'right', fontWeight: 500 }}>{t.status}</span>
                    </div>
                  ))}
                </>
              )}
            </div>

            {/* 4. Work in Progress */}
            <div className="mb-6" style={{ display: hiddenSections.has(4) ? 'none' : undefined }}>
              <SectionHeader n={sn[4]} title="Work in Progress" />
              {data.inProgressToday.length === 0 ? (
                <p style={{ fontSize: 12, color: '#a8a8a8', fontStyle: 'italic' }}>No items currently In Progress</p>
              ) : (
                <>
                  <div className="flex gap-3 py-1 mb-1" style={{ borderBottom: '1px solid #e0e0e0' }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 90 }}>TICKET</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', flex: 1 }}>SUMMARY</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 120, textAlign: 'right' }}>OWNER</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 110, textAlign: 'right' }}>STATUS</span>
                  </div>
                  {data.inProgressToday.map(t => {
                    const sk = (t.status || '').toLowerCase();
                    const sBg = ['done','closed','resolved','complete','completed'].includes(sk) ? '#dcfce7' : sk === 'in progress' ? '#fff7ed' : (sk === 'code review' || sk === 'in review') ? '#f3e8ff' : '#f3f4f6';
                    const sFg = ['done','closed','resolved','complete','completed'].includes(sk) ? '#15803d' : sk === 'in progress' ? '#c2410c' : (sk === 'code review' || sk === 'in review') ? '#7e22ce' : '#374151';
                    return (
                    <div key={t.key} className="flex items-start gap-3 py-1.5" style={{ borderBottom: '1px solid #f4f4f4' }}>
                      <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 11, color: 'var(--interactive)', flexShrink: 0, minWidth: 90 }}>{t.key}</span>
                      <span style={{ fontSize: 12, color: '#161616', flex: 1 }}>{t.summary}</span>
                      <span style={{ fontSize: 12, color: '#525252', flexShrink: 0, minWidth: 120, textAlign: 'right' }}>{t.assignee}</span>
                      <span style={{ flexShrink: 0, minWidth: 110, textAlign: 'right' }}>
                        {t.status ? <span style={{ display: 'inline-block', padding: '1px 8px', fontSize: 11, fontWeight: 600, background: sBg, color: sFg }}>{t.status}</span> : <span style={{ fontSize: 12, color: '#a8a8a8' }}>—</span>}
                      </span>
                    </div>
                    );
                  })}
                </>
              )}
            </div>

            {/* 5. Blockers */}
            <div className="mb-6" style={{ display: hiddenSections.has(5) ? 'none' : undefined }}>
              <SectionHeader n={sn[5]} title="Blockers / Dependencies" />
              {data.blockers.length === 0 ? (
                <p style={{ fontSize: 12, color: '#24a148', fontWeight: 500 }}>✓ No active blockers</p>
              ) : (
                <>
                  <div className="flex gap-3 py-1 mb-1" style={{ borderBottom: '1px solid #e0e0e0' }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 90 }}>TICKET</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', flex: 1 }}>BLOCKER / DESCRIPTION</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 120, textAlign: 'right' }}>OWNER</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 90, textAlign: 'right' }}>ACTION</span>
                  </div>
                  {data.blockers.map(t => (
                    <div key={t.key} className="flex items-start gap-3 py-1.5" style={{ borderBottom: '1px solid #f4f4f4', background: 'rgba(218,30,40,0.02)' }}>
                      <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 11, color: '#da1e28', flexShrink: 0, minWidth: 90 }}>{t.key}</span>
                      <span style={{ fontSize: 12, color: '#161616', flex: 1 }}>{t.summary}</span>
                      <span style={{ fontSize: 12, color: '#525252', flexShrink: 0, minWidth: 120, textAlign: 'right' }}>{t.assignee}</span>
                      <Placeholder text="[Fill]" />
                    </div>
                  ))}
                </>
              )}
            </div>

            {/* 6. Aging Items */}
            <div className="mb-6" style={{ display: hiddenSections.has(6) ? 'none' : undefined }}>
              <SectionHeader n={sn[6]} title="Aging Items" />
              {data.agingItems.length === 0 ? (
                <p style={{ fontSize: 12, color: '#24a148', fontWeight: 500 }}>✓ No items aged beyond 5 days in current status</p>
              ) : (
                <>
                  <div className="flex gap-3 py-1 mb-1" style={{ borderBottom: '1px solid #e0e0e0' }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 90 }}>TICKET</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', flex: 1 }}>SUMMARY</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 110 }}>STATUS</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 70, textAlign: 'right' }}>DAYS</span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#525252', minWidth: 120, textAlign: 'right' }}>OWNER</span>
                  </div>
                  {data.agingItems.map(t => (
                    <div key={t.key} className="flex items-start gap-3 py-1.5" style={{ borderBottom: '1px solid #f4f4f4', background: (t.daysInStatus ?? 0) >= 10 ? 'rgba(218,30,40,0.03)' : 'rgba(241,194,27,0.03)' }}>
                      <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 11, color: 'var(--interactive)', flexShrink: 0, minWidth: 90 }}>{t.key}</span>
                      <span style={{ fontSize: 12, color: '#161616', flex: 1 }}>{t.summary}</span>
                      <span style={{ fontSize: 11, color: '#525252', minWidth: 110 }}>{t.status}</span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: (t.daysInStatus ?? 0) >= 10 ? '#da1e28' : '#b28400', minWidth: 70, textAlign: 'right', fontFamily: 'IBM Plex Mono, monospace' }}>
                        {t.daysInStatus}d
                      </span>
                      <span style={{ fontSize: 12, color: '#525252', minWidth: 120, textAlign: 'right' }}>{t.assignee}</span>
                    </div>
                  ))}
                </>
              )}
            </div>

            {/* 7. WIP Status */}
            <div className="mb-6" style={{ display: hiddenSections.has(7) ? 'none' : undefined }}>
              <SectionHeader n={sn[7]} title="WIP Status" />
              <div className="flex gap-3">
                {[
                  { label: 'In Review', value: data.wip.codeReview, color: '#8a3ffc' },
                  { label: 'In Progress', value: data.wip.development, color: '#0f62fe' },
                  { label: 'Testing', value: data.wip.qa, color: '#0072c3' },
                  { label: 'Acceptance Testing', value: data.wip.uat, color: '#007d79' },
                ].map(w => (
                  <div key={w.label} style={{ background: '#f4f4f4', border: '1px solid #e0e0e0', padding: '10px 16px', minWidth: 100 }}>
                    <p style={{ fontSize: 11, color: '#525252', marginBottom: 2 }}>{w.label}</p>
                    <p style={{ fontSize: 24, fontWeight: 300, color: w.color }}>{w.value}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* 8. QA / Defect Status */}
            <div className="mb-6" style={{ display: hiddenSections.has(8) ? 'none' : undefined }}>
              <SectionHeader n={sn[8]} title="QA / Defect Status" />
              <Row label="New Defects:"         value={<Placeholder text="[To be filled]" />} />
              <Row label="Fixed Defects:"       value={<Placeholder text="[To be filled]" />} />
              <Row label="Open Defects:"        value={<Placeholder text="[To be filled]" />} />
              <Row label="Automation Progress:" value={<Placeholder text="[To be filled]" />} />
              <Row label="Test Execution:"      value={<Placeholder text="[To be filled]" />} />
            </div>

            {/* 9. Risks / Concerns */}
            <div className="mb-6" style={{ display: hiddenSections.has(9) ? 'none' : undefined }}>
              <SectionHeader n={sn[9]} title="Risks / Concerns" />
              {/* Column headers */}
              <div className="flex gap-2 mb-1" style={{ borderBottom: '1px solid #e0e0e0', paddingBottom: 4 }}>
                <span style={{ flex: 2, fontSize: 11, fontWeight: 600, color: '#525252' }}>RISK</span>
                <span style={{ flex: 1, fontSize: 11, fontWeight: 600, color: '#525252' }}>IMPACT</span>
                <span style={{ flex: 2, fontSize: 11, fontWeight: 600, color: '#525252' }}>MITIGATION</span>
                <span style={{ width: 28 }} />
              </div>
              {risks.map((row, i) => (
                <div key={i} className="flex gap-2 mb-2 items-start">
                  <textarea
                    value={row.risk}
                    onChange={e => updateRisk(i, 'risk', e.target.value)}
                    placeholder="Describe risk…"
                    rows={2}
                    style={{ flex: 2, fontSize: 12, padding: '5px 8px', border: '1px solid #e0e0e0', borderRadius: 0, resize: 'vertical', fontFamily: 'inherit', color: '#161616', background: '#fff8f0' }}
                  />
                  <textarea
                    value={row.impact}
                    onChange={e => updateRisk(i, 'impact', e.target.value)}
                    placeholder="Impact…"
                    rows={2}
                    style={{ flex: 1, fontSize: 12, padding: '5px 8px', border: '1px solid #e0e0e0', borderRadius: 0, resize: 'vertical', fontFamily: 'inherit', color: '#161616', background: '#fff8f0' }}
                  />
                  <textarea
                    value={row.mitigation}
                    onChange={e => updateRisk(i, 'mitigation', e.target.value)}
                    placeholder="Mitigation plan…"
                    rows={2}
                    style={{ flex: 2, fontSize: 12, padding: '5px 8px', border: '1px solid #e0e0e0', borderRadius: 0, resize: 'vertical', fontFamily: 'inherit', color: '#161616', background: '#fff8f0' }}
                  />
                  <button
                    onClick={() => removeRisk(i)}
                    disabled={risks.length === 1}
                    title="Remove row"
                    style={{ width: 28, height: 28, marginTop: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: '1px solid #e0e0e0', cursor: risks.length === 1 ? 'not-allowed' : 'pointer', color: '#da1e28', opacity: risks.length === 1 ? 0.3 : 1, flexShrink: 0 }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }}>remove</span>
                  </button>
                </div>
              ))}
              <button
                onClick={addRisk}
                className="daily-report-no-print"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', fontSize: 12, background: 'transparent', color: '#0f62fe', border: '1px dashed #0f62fe', cursor: 'pointer', marginTop: 4 }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 14 }}>add</span>
                Add Row
              </button>
            </div>

            {/* 10. Support Needed */}
            <div className="mb-6" style={{ display: hiddenSections.has(10) ? 'none' : undefined }}>
              <SectionHeader n={sn[10]} title="Support Needed" />
              {/* Column headers */}
              <div className="flex gap-2 mb-1" style={{ borderBottom: '1px solid #e0e0e0', paddingBottom: 4 }}>
                <span style={{ flex: 3, fontSize: 11, fontWeight: 600, color: '#525252' }}>DECISION / HELP NEEDED</span>
                <span style={{ flex: 1, fontSize: 11, fontWeight: 600, color: '#525252' }}>OWNER</span>
                <span style={{ flex: 1, fontSize: 11, fontWeight: 600, color: '#525252' }}>REQUIRED BY</span>
                <span style={{ width: 28 }} />
              </div>
              {supports.map((row, i) => (
                <div key={i} className="flex gap-2 mb-2 items-start">
                  <textarea
                    value={row.decision}
                    onChange={e => updateSupport(i, 'decision', e.target.value)}
                    placeholder="Decision or help needed…"
                    rows={2}
                    style={{ flex: 3, fontSize: 12, padding: '5px 8px', border: '1px solid #e0e0e0', borderRadius: 0, resize: 'vertical', fontFamily: 'inherit', color: '#161616', background: '#f0f4ff' }}
                  />
                  <textarea
                    value={row.owner}
                    onChange={e => updateSupport(i, 'owner', e.target.value)}
                    placeholder="Owner…"
                    rows={2}
                    style={{ flex: 1, fontSize: 12, padding: '5px 8px', border: '1px solid #e0e0e0', borderRadius: 0, resize: 'vertical', fontFamily: 'inherit', color: '#161616', background: '#f0f4ff' }}
                  />
                  <textarea
                    value={row.requiredBy}
                    onChange={e => updateSupport(i, 'requiredBy', e.target.value)}
                    placeholder="Date / deadline…"
                    rows={2}
                    style={{ flex: 1, fontSize: 12, padding: '5px 8px', border: '1px solid #e0e0e0', borderRadius: 0, resize: 'vertical', fontFamily: 'inherit', color: '#161616', background: '#f0f4ff' }}
                  />
                  <button
                    onClick={() => removeSupport(i)}
                    disabled={supports.length === 1}
                    title="Remove row"
                    style={{ width: 28, height: 28, marginTop: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: '1px solid #e0e0e0', cursor: supports.length === 1 ? 'not-allowed' : 'pointer', color: '#da1e28', opacity: supports.length === 1 ? 0.3 : 1, flexShrink: 0 }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 14 }}>remove</span>
                  </button>
                </div>
              ))}
              <button
                onClick={addSupport}
                className="daily-report-no-print"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', fontSize: 12, background: 'transparent', color: '#0f62fe', border: '1px dashed #0f62fe', cursor: 'pointer', marginTop: 4 }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 14 }}>add</span>
                Add Row
              </button>
            </div>

            {/* 11. Team Availability */}
            <div className="mb-6" style={{ display: hiddenSections.has(11) ? 'none' : undefined }}>
              <SectionHeader n={sn[11]} title="Team Availability" />
              {data.teamMembers.length === 0 ? (
                <Placeholder text="[No team members configured — add assignees in Project Settings]" />
              ) : (
                <>
                  <p className="daily-report-no-print daily-report-no-export" style={{ fontSize: 11, color: '#525252', marginBottom: 8, fontStyle: 'italic' }}>
                    Showing the saved availability for the current report week.
                  </p>
                  <div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, tableLayout: 'fixed' }}>
                      <thead>
                        <tr style={{ background: '#f4f4f4' }}>
                          <th style={{ textAlign: 'left', padding: '7px 10px', fontSize: 11, fontWeight: 600, color: '#525252', borderBottom: '2px solid #e0e0e0', width: '22%' }}>TEAM MEMBER</th>
                          {weekDays.map(d => (
                            <th
                              key={d.date}
                              style={{
                                padding: '7px 10px',
                                fontSize: 11,
                                fontWeight: 600,
                                color: d.isToday ? '#0f62fe' : d.isPast ? '#8d8d8d' : '#525252',
                                background: d.isPast ? '#f4f4f4' : '#ffffff',
                                borderBottom: '2px solid #e0e0e0',
                                textAlign: 'center',
                                width: `${78 / weekDays.length}%`,
                              }}
                            >
                              <div>{d.dayName}</div>
                              <div style={{ fontSize: 10, fontWeight: 400, color: d.isToday ? '#0f62fe' : d.isPast ? '#8d8d8d' : '#a8a8a8' }}>{d.shortDate}</div>
                              {d.isToday && <div style={{ fontSize: 9, letterSpacing: '0.06em', color: '#0f62fe', marginTop: 1 }}>TODAY</div>}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.teamMembers.map((name, ri) => (
                          <tr key={name} style={{ borderBottom: '1px solid #f4f4f4', background: ri % 2 === 0 ? '#ffffff' : '#fafafa' }}>
                            <td style={{ padding: '8px 10px', fontSize: 12, color: '#161616', fontWeight: 500, width: '22%' }}>{name}</td>
                            {weekDays.map(d => {
                              const unavail = !!(unavailableMap[name]?.[d.date]);
                              const isActiveDay = d.isToday || d.isFuture;
                              return (
                                <td key={d.date} style={{ padding: '6px 8px', textAlign: 'center', width: `${78 / weekDays.length}%`, background: d.isPast ? '#f4f4f4' : 'transparent' }}>
                                  <button
                                    onClick={() => {
                                      if (!isActiveDay) return;
                                      toggleUnavailable(name, d.date);
                                    }}
                                    disabled={!isActiveDay}
                                    title={isActiveDay
                                      ? `Click to mark ${name} as ${unavail ? 'available' : 'unavailable'} on ${d.dayName}`
                                      : `Saved availability for ${name} on ${d.dayName}`}
                                    style={{
                                      display: 'inline-block',
                                      padding: '3px 10px',
                                      fontSize: 11,
                                      fontWeight: 600,
                                      border: 'none',
                                      cursor: isActiveDay ? 'pointer' : 'default',
                                      borderRadius: 2,
                                      minWidth: 88,
                                      background: !isActiveDay
                                        ? (unavail ? 'rgba(218,30,40,0.08)' : 'rgba(36,161,72,0.08)')
                                        : unavail ? 'rgba(218,30,40,0.1)' : 'rgba(36,161,72,0.1)',
                                      color: !isActiveDay
                                        ? (unavail ? '#a2191f' : '#2d6a3a')
                                        : unavail ? '#da1e28' : '#24a148',
                                      outline: 'none',
                                      opacity: isActiveDay ? 1 : 0.85,
                                    }}
                                  >
                                    {unavail ? 'Unavailable' : 'Available'}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div style={{ borderTop: '1px solid #e0e0e0', paddingTop: 12, marginTop: 16, fontSize: 11, color: '#a8a8a8', textAlign: 'center' }}>
              CR-Reporting · {data.projectName} · Generated {data.dateDisplay} · Prepared by {data.preparedBy}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}




