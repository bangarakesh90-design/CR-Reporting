import { useState, type ReactNode } from 'react';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import FloatingChatbot from '../FloatingChatbot';

const STORAGE_KEY = 'cr_selected_projects_v2';

interface Props {
  children: (projectId: number | null, projectIds: number[]) => ReactNode;
}

export default function AppShell({ children }: Props) {
  const [selectedProjectIds, setSelectedProjectIds] = useState<number[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as number[];
        if (Array.isArray(parsed) && parsed.length > 0) return [Number(parsed[0])];
      }
      const legacy = localStorage.getItem('cr_selected_project');
      if (legacy) return [Number(legacy)];
    } catch {
      // ignore invalid stored values
    }
    return [];
  });

  const primaryProjectId: number | null = selectedProjectIds[0] ?? null;

  function handleProjectsChange(ids: number[]) {
    const next = ids.length > 0 ? [ids[0]] : [];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSelectedProjectIds(next);
  }

  return (
    <div className="min-h-screen" style={{ background: '#f4f4f4' }}>
      <TopBar
        selectedProjectIds={selectedProjectIds}
        onProjectsChange={handleProjectsChange}
      />
      <Sidebar />
      <main className="ml-64 pt-16 min-h-screen">
        <div className="p-6">
          {children(primaryProjectId, selectedProjectIds)}
        </div>
      </main>
      <FloatingChatbot />
    </div>
  );
}
