import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import type { JiraEpic } from '../../types';

interface Props {
  epics: JiraEpic[];
}

const COLORS = ['#F26522', '#fb923c', '#fdba74', '#fed7aa', '#fde68a', '#d1fae5', '#a7f3d0', '#6ee7b7'];

export default function EpicDonutChart({ epics }: Props) {
  if (epics.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-48 text-gray-400">
        <span className="material-symbols-outlined text-4xl mb-2">donut_large</span>
        <p className="text-sm">No epics found</p>
      </div>
    );
  }

  const data = epics.map(epic => ({
    name: epic.summary.length > 20 ? epic.summary.slice(0, 20) + '…' : epic.summary,
    value: Math.max(epic.totalStories, 1),
    completed: epic.completedStories,
    total: epic.totalStories,
    pct: epic.totalStories > 0 ? Math.round((epic.completedStories / epic.totalStories) * 100) : 0,
  }));

  const totalCompleted = epics.reduce((sum, e) => sum + e.completedStories, 0);
  const totalStories = epics.reduce((sum, e) => sum + e.totalStories, 0);
  const overallPct = totalStories > 0 ? Math.round((totalCompleted / totalStories) * 100) : 0;

  return (
    <div className="relative">
      <ResponsiveContainer width="100%" height={240}>
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            innerRadius={70}
            outerRadius={100}
            paddingAngle={2}
            dataKey="value"
          >
            {data.map((_, index) => (
              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip
            formatter={(_value, _name, props) => [
              `${props.payload.completed}/${props.payload.total} stories (${props.payload.pct}%)`,
              props.payload.name
            ]}
          />
        </PieChart>
      </ResponsiveContainer>
      {/* Center label */}
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <span className="text-3xl font-bold text-on-surface">{overallPct}%</span>
        <span className="text-xs text-gray-500">complete</span>
      </div>
    </div>
  );
}
