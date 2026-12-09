import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import * as api from '../../api';
import type { Project } from '../../types';

interface TopBarProps {
  selectedProjectIds: number[];
  onProjectsChange: (ids: number[]) => void;
}

export default function TopBar({ selectedProjectIds, onProjectsChange }: TopBarProps) {
  const { user, logout, isRole } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [projDropOpen, setProjDropOpen] = useState(false);
  const projDropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.getProjects().then(res => {
      setProjects(res.data);
      const ids = res.data.map((p: Project) => p.id);
      if (selectedProjectIds.length === 0 && ids.length > 0) {
        onProjectsChange([ids[0]]);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (projDropRef.current && !projDropRef.current.contains(e.target as Node)) {
        setProjDropOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  function selectProject(id: number) {
    onProjectsChange([id]);
    setProjDropOpen(false);
  }

  function handleLogout() {
    logout();
    navigate('/login');
  }

  const primaryId = selectedProjectIds[0] ?? null;
  const selectedProjectId = selectedProjectIds[0] ?? null;
  const selLabel = selectedProjectId === null
    ? 'Select Project'
    : (projects.find(p => p.id === selectedProjectId)?.name ?? 'Loading...');

  return (
    <header className="h-16 fixed top-0 left-0 right-0 z-40 flex items-center px-6 justify-between" style={{ background: '#161616', borderBottom: '1px solid #393939' }}>
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 flex items-center justify-center" style={{ background: 'var(--interactive)' }}>
          <span className="material-symbols-outlined text-white text-base">bar_chart</span>
        </div>
        <span className="text-base font-semibold tracking-tight" style={{ color: '#f4f4f4' }}>CR-Reporting</span>
      </div>

      {projects.length > 0 && (
        <div ref={projDropRef} className="relative flex items-center gap-2">
          <span className="text-xs uppercase tracking-widest hidden sm:block" style={{ color: '#8d8d8d', letterSpacing: '0.08em' }}>Project</span>

          <button
            onClick={() => setProjDropOpen(v => !v)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              background: '#262626', color: '#f4f4f4',
              border: projDropOpen ? '1px solid var(--interactive)' : '1px solid #393939',
              borderRadius: 0, minHeight: 36, padding: '0 12px', fontSize: 13,
              cursor: 'pointer', maxWidth: 280,
            }}
          >
            <span className="truncate">{selLabel}</span>
            <span className="material-symbols-outlined" style={{ fontSize: 16, color: '#8d8d8d', flexShrink: 0 }}>
              {projDropOpen ? 'expand_less' : 'expand_more'}
            </span>
          </button>

          {projDropOpen && (
            <div
              style={{
                position: 'absolute', top: 40, left: 0, zIndex: 100,
                background: '#262626', border: '1px solid #393939',
                minWidth: 300, maxHeight: 360, overflowY: 'auto',
                boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
              }}
            >
              <div style={{ padding: '8px 12px', borderBottom: '1px solid #393939', fontSize: 11, color: '#8d8d8d', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Select One Project
              </div>

              {projects.map(p => {
                const checked = selectedProjectId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectProject(p.id)}
                    className="w-full text-left"
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 12px', cursor: 'pointer',
                      background: checked ? 'rgba(15,98,254,0.12)' : 'transparent',
                      borderBottom: '1px solid #393939',
                    }}
                    onMouseEnter={e => { if (!checked) e.currentTarget.style.background = '#393939'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = checked ? 'rgba(15,98,254,0.12)' : 'transparent'; }}
                  >
                    <div style={{
                      width: 16, height: 16, flexShrink: 0, borderRadius: '50%',
                      border: checked ? '2px solid var(--interactive)' : '2px solid #6f6f6f',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      {checked && (
                        <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--interactive)' }} />
                      )}
                    </div>
                    <span style={{ fontSize: 13, color: checked ? '#f4f4f4' : '#c6c6c6', flex: 1 }}>{p.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="relative flex items-center gap-3">
        <span className="text-sm hidden md:block" style={{ color: '#c6c6c6' }}>{user?.name}</span>
        <button
          onClick={() => setMenuOpen(!menuOpen)}
          className="w-9 h-9 flex items-center justify-center font-semibold text-sm text-white"
          style={{ background: 'var(--interactive)', borderRadius: 0 }}
        >
          {user?.name?.charAt(0).toUpperCase()}
        </button>

        {menuOpen && (
          <div className="absolute top-12 right-0 w-52 z-50 overflow-hidden shadow-level-2" style={{ background: '#262626', border: '1px solid #393939', borderRadius: 0 }}>
            <div className="px-4 py-3" style={{ borderBottom: '1px solid #393939' }}>
              <p className="text-sm font-semibold" style={{ color: '#f4f4f4' }}>{user?.name}</p>
              <p className="text-xs mt-0.5" style={{ color: '#8d8d8d' }}>{user?.email}</p>
              <span className="inline-block mt-1.5 text-xs px-2 py-0.5 font-medium capitalize" style={{ background: 'rgba(15,98,254,0.2)', color: '#78a9ff', borderRadius: 0 }}>
                {user?.role}
              </span>
            </div>
            {isRole('superuser', 'admin') && (
              <button
                onClick={() => { setMenuOpen(false); navigate('/settings/' + primaryId); }}
                className="w-full text-left px-4 py-2.5 text-sm flex items-center gap-2 transition-colors"
                style={{ color: '#c6c6c6', background: 'transparent' }}
                onMouseEnter={e => (e.currentTarget.style.background = '#393939')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                <span className="material-symbols-outlined text-base">settings</span>
                Project Settings
              </button>
            )}
            <button
              onClick={handleLogout}
              className="w-full text-left px-4 py-2.5 text-sm flex items-center gap-2 transition-colors"
              style={{ color: '#ff8389', background: 'transparent', borderTop: '1px solid #393939' }}
              onMouseEnter={e => (e.currentTarget.style.background = '#2d1b1b')}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            >
              <span className="material-symbols-outlined text-base">logout</span>
              Sign Out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
