import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import type { ResponseBlock, Tone } from './types';

const TONE_COLOR: Record<Tone, string> = {
  positive: '#24a148',
  warning: '#8a6a00',
  critical: '#da1e28',
  info: 'var(--interactive)',
  neutral: '#525252',
};
const TONE_BG: Record<Tone, string> = {
  positive: 'rgba(36,161,72,0.1)',
  warning: 'rgba(241,194,27,0.15)',
  critical: 'rgba(218,30,40,0.08)',
  info: 'rgba(15,98,254,0.08)',
  neutral: '#f4f4f4',
};
const TONE_ICON: Record<Tone, string> = {
  positive: 'check_circle',
  warning: 'warning',
  critical: 'error',
  info: 'info',
  neutral: 'circle',
};
const TONE_FILL: Record<Tone, string> = {
  positive: 'rgba(36,161,72,0.6)',
  warning: 'rgba(241,194,27,0.6)',
  critical: 'rgba(218,30,40,0.6)',
  info: 'var(--interactive)',
  neutral: '#8d8d8d',
};

function KpiTile({ label, value, icon, tone, sub }: { label: string; value: string | number; icon?: string; tone?: Tone; sub?: string }) {
  return (
    <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)', borderRadius: 0, padding: '10px 12px', minWidth: 110 }}>
      <div className="flex items-center justify-between mb-1.5">
        <span style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#525252' }}>{label}</span>
        {icon && (
          <span className="material-symbols-outlined" style={{ fontSize: 14, color: tone ? TONE_COLOR[tone] : 'var(--interactive)' }}>{icon}</span>
        )}
      </div>
      <div style={{ fontSize: 20, fontWeight: 300, color: '#161616', lineHeight: 1.1 }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: '#6f6f6f', marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

export function ResponseBlockView({ block }: { block: ResponseBlock }) {
  switch (block.type) {
    case 'text':
      return <p style={{ fontSize: 13, lineHeight: 1.6, color: '#161616', margin: 0, whiteSpace: 'pre-wrap' }}>{block.text}</p>;

    case 'kpi':
      return <KpiTile {...block} />;

    case 'kpiGroup':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(block.items.length, 3)}, 1fr)`, gap: 8 }}>
          {block.items.map((item, i) => <KpiTile key={i} {...item} />)}
        </div>
      );

    case 'progress': {
      const tone = block.tone || 'info';
      const pct = Math.min(100, Math.max(0, block.percent));
      return (
        <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', padding: '10px 12px' }}>
          <div className="flex items-center justify-between mb-1.5">
            <span style={{ fontSize: 12, fontWeight: 500, color: '#525252' }}>{block.label}</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: TONE_COLOR[tone] }}>{pct}%</span>
          </div>
          <div style={{ height: 8, background: '#f4f4f4', border: '1px solid #e0e0e0', position: 'relative', overflow: 'hidden' }}>
            <div style={{ position: 'absolute', inset: 0, width: `${pct}%`, background: TONE_FILL[tone] }} />
          </div>
          {block.sub && <div style={{ fontSize: 11, color: '#6f6f6f', marginTop: 4 }}>{block.sub}</div>}
        </div>
      );
    }

    case 'table':
      return (
        <div style={{ border: '1px solid #e0e0e0', overflowX: 'auto', maxWidth: '100%' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead style={{ background: '#f4f4f4' }}>
              <tr>
                {block.columns.map((c, i) => (
                  <th key={i} style={{ textAlign: 'left', padding: '6px 10px', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#525252', borderBottom: '1px solid #e0e0e0', whiteSpace: 'nowrap' }}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, ri) => (
                <tr key={ri} style={{ borderTop: '1px solid #e0e0e0' }}>
                  {row.map((cell, ci) => (
                    <td key={ci} style={{ padding: '6px 10px', color: '#161616', whiteSpace: 'nowrap' }}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case 'barChart':
      return (
        <div style={{ border: '1px solid #e0e0e0', background: '#ffffff', padding: '10px 12px' }}>
          {block.label && <p style={{ fontSize: 11, fontWeight: 600, color: '#525252', margin: '0 0 8px' }}>{block.label}</p>}
          <ResponsiveContainer width="100%" height={Math.max(60, block.data.length * 28)}>
            <BarChart data={block.data} layout="vertical" margin={{ left: 4, right: 28, top: 0, bottom: 0 }}>
              <CartesianGrid horizontal={false} stroke="#f4f4f4" />
              <XAxis type="number" tick={{ fontSize: 10, fill: '#6f6f6f' }} tickLine={false} axisLine={false} />
              <YAxis dataKey="name" type="category" tick={{ fontSize: 11, fill: '#161616' }} tickLine={false} axisLine={false} width={82} />
              <Tooltip cursor={{ fill: 'rgba(15,98,254,0.04)' }} contentStyle={{ fontSize: 12, border: '1px solid #e0e0e0', borderRadius: 0 }} />
              <Bar dataKey="value" radius={0} fill="#0f62fe" maxBarSize={16} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      );

    case 'insight':
      return (
        <div style={{ background: TONE_BG[block.tone], borderLeft: `3px solid ${TONE_COLOR[block.tone]}`, padding: '8px 12px' }}>
          <div className="flex items-center gap-1.5 mb-1">
            <span className="material-symbols-outlined" style={{ fontSize: 14, color: TONE_COLOR[block.tone] }}>{TONE_ICON[block.tone]}</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#161616' }}>{block.title}</span>
          </div>
          <p style={{ fontSize: 12, color: '#525252', margin: 0, lineHeight: 1.5 }}>{block.detail}</p>
        </div>
      );

    case 'recommendation':
      return (
        <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderLeft: '3px solid var(--interactive)', padding: '10px 12px' }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: '#161616', margin: '0 0 4px' }}>{block.issue}</p>
          <p style={{ fontSize: 11, color: '#6f6f6f', margin: '0 0 6px' }}>{block.evidence}</p>
          <p style={{ fontSize: 12, color: 'var(--interactive)', margin: 0, fontWeight: 500 }}>&rarr; {block.action}</p>
          {block.refs && block.refs.length > 0 && (
            <p style={{ fontSize: 10, color: '#8d8d8d', marginTop: 6, fontFamily: 'IBM Plex Mono, Consolas, monospace' }}>{block.refs.join(', ')}</p>
          )}
        </div>
      );

    default:
      return null;
  }
}

export function ResponseBlocksView({ blocks }: { blocks: ResponseBlock[] }) {
  if (blocks.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {blocks.map((b, i) => <ResponseBlockView key={i} block={b} />)}
    </div>
  );
}
