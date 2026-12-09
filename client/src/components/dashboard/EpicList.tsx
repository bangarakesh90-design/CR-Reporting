import type { JiraEpic } from '../../types';

interface Props {
  epics: JiraEpic[];
}

function formatDueDate(dueDate: string | null): string | null {
  if (!dueDate) return null;
  const date = new Date(`${dueDate}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dueDate;
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function EpicList({ epics }: Props) {
  if (epics.length === 0) {
    return <p className="text-sm text-gray-400 italic">No epics available</p>;
  }

  return (
    <div className="space-y-4">
      {epics.map(epic => {
        const pct = epic.totalStories > 0 ? Math.round((epic.completedStories / epic.totalStories) * 100) : 0;
        const dueDateLabel = formatDueDate(epic.dueDate);
        return (
          <div key={epic.key}>
            <div className="flex justify-between items-center mb-1.5 gap-3">
              <span className="text-xs font-normal truncate max-w-[75%]" title={epic.summary} style={{ color: '#161616' }}>
                {epic.summary}
              </span>
              <span className="text-xs font-semibold ml-2 shrink-0" style={{ color: 'var(--interactive)' }}>{pct}%</span>
            </div>
            <div className="w-full h-1.5 overflow-hidden" style={{ background: '#e0e0e0', borderRadius: 0 }}>
              <div
                className="h-full transition-all duration-500"
                style={{ width: `${pct}%`, background: pct === 100 ? 'var(--support-success, #24a148)' : 'var(--interactive)', borderRadius: 0 }}
              />
            </div>
            {dueDateLabel && (
              <p className="text-xs mt-1" style={{ color: '#8d6e00' }}>
                Due: {dueDateLabel}
              </p>
            )}
            <p className="text-xs mt-1" style={{ color: '#6f6f6f' }}>
              {pct === 100
                ? <span style={{ color: '#24a148', fontWeight: 500 }}>Complete</span>
                : `${epic.completedStories}/${epic.totalStories} stories`}
            </p>
          </div>
        );
      })}
    </div>
  );
}

