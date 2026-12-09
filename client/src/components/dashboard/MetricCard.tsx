interface Props {
  label: string;
  value: string | number;
  icon: string;
  progress?: number;
  color?: string;
}

export default function MetricCard({ label, value, icon, progress, color = 'text-primary' }: Props) {
  return (
    <div className="flex flex-col justify-between p-5 transition-shadow" style={{ background: '#ffffff', border: '1px solid #e0e0e0', boxShadow: '0 1px 2px rgba(0,0,0,0.08)', borderRadius: 0 }}>
      <div className="flex justify-between items-start">
        <span className="uppercase tracking-widest text-xs font-semibold" style={{ color: '#525252', letterSpacing: '0.08em', fontSize: '11px' }}>{label}</span>
        <div className={`p-2 ${color}`} style={{ background: 'rgba(15,98,254,0.08)' }}>
          <span className="material-symbols-outlined text-xl">{icon}</span>
        </div>
      </div>
      <div className="mt-4">
        <div className="font-light" style={{ fontSize: '28px', color: '#161616', fontWeight: 300 }}>{value}</div>
        {progress !== undefined && (
          <div className="w-full h-1 mt-3 overflow-hidden" style={{ background: '#e0e0e0', borderRadius: 0 }}>
            <div
              className="h-full transition-all duration-700"
              style={{ width: `${Math.min(100, progress)}%`, background: 'var(--interactive)', borderRadius: 0 }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
