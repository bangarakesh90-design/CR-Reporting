import { useState, useEffect } from 'react';
import type React from 'react';
import * as api from '../api';
import type { User, Project } from '../types';
import UserModal from '../components/users/UserModal';
import { useChatbot } from '../contexts/ChatbotContext';
import type { UserMgmtChatData } from '../chatbot/registry';

const ROLE_BADGE: Record<string, string> = {
  superuser: '',
  admin:     '',
  viewer:    '',
};
const ROLE_BADGE_STYLE: Record<string, React.CSSProperties> = {
  superuser: { background: 'rgba(15,98,254,0.15)', color: '#0043ce', borderRadius: 0 },
  admin:     { background: 'rgba(15,98,254,0.08)', color: 'var(--interactive)', borderRadius: 0 },
  viewer:    { background: '#e0e0e0', color: '#525252', borderRadius: 0 },
};

export default function UserManagementPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editUser, setEditUser] = useState<User | null>(null);

  async function loadData() {
    setLoading(true);
    try {
      const [usersRes, projectsRes] = await Promise.all([api.getUsers(), api.getProjects()]);
      setUsers(usersRes.data);
      setProjects(projectsRes.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);

  async function handleDeactivate(user: User) {
    if (!confirm(`${user.is_active ? 'Deactivate' : 'Reactivate'} ${user.name}?`)) return;
    await api.updateUser(user.id, { isActive: !user.is_active });
    loadData();
  }

  function openEdit(user: User) {
    setEditUser(user);
    setModalOpen(true);
  }

  function openAdd() {
    setEditUser(null);
    setModalOpen(true);
  }

  const filtered = users.filter(u =>
    u.name.toLowerCase().includes(search.toLowerCase()) ||
    u.email.toLowerCase().includes(search.toLowerCase())
  );

  const activeCount = users.filter(u => u.is_active).length;

  const { setPageContext } = useChatbot();
  useEffect(() => {
    if (!users.length && !projects.length) { setPageContext(null); return; }
    const lines: string[] = [];
    lines.push(`Page: User Management`);
    lines.push(`Total users: ${users.length} (${activeCount} active, ${users.length - activeCount} inactive)`);
    lines.push(`Projects: ${projects.length}`);

    const byRole: Record<string, string[]> = {};
    users.forEach(u => {
      if (!byRole[u.role]) byRole[u.role] = [];
      byRole[u.role].push(u.name);
    });
    lines.push(`\nUsers by role:`);
    Object.entries(byRole).forEach(([role, names]) => {
      lines.push(`  ${role} (${names.length}): ${names.join(', ')}`);
    });

    if (projects.length > 0) {
      lines.push(`\nProjects: ${projects.map((p: Project) => p.name).join(', ')}`);
    }

    const chatData: UserMgmtChatData = {
      users: users.map(u => ({ name: u.name, email: u.email, role: u.role, isActive: u.is_active, projects: u.projects || '' })),
      projects: projects.map(p => ({ name: p.name })),
    };

    setPageContext({ pageName: 'User Management', summary: lines.join('\n'), data: chatData });
    return () => setPageContext(null);
  }, [users, projects, activeCount, setPageContext]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-normal" style={{ color: '#161616' }}>User Management</h1>
          <p className="text-sm mt-1" style={{ color: '#525252' }}>Manage system users and their project access</p>
        </div>
        <button
          onClick={openAdd}
          className="flex items-center gap-2 px-4 text-white text-sm font-normal transition-colors"
          style={{ minHeight: '40px', background: 'var(--interactive)', border: 'none', borderRadius: 0 }}
          onMouseEnter={e => (e.currentTarget.style.background = 'var(--interactive-hover)')}
          onMouseLeave={e => (e.currentTarget.style.background = 'var(--interactive)')}
        >
          <span className="material-symbols-outlined text-base">person_add</span>
          Add User
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Total Users', value: users.length, icon: 'group' },
          { label: 'Active', value: activeCount, icon: 'check_circle' },
          { label: 'Inactive', value: users.length - activeCount, icon: 'person_off' },
          { label: 'Projects', value: projects.length, icon: 'folder_open' },
        ].map(stat => (
          <div key={stat.label} style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }} className="p-4">
            <p className="text-xs font-semibold uppercase mb-2" style={{ color: '#525252', letterSpacing: '0.08em' }}>{stat.label}</p>
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-xl" style={{ color: 'var(--interactive)' }}>{stat.icon}</span>
              <span className="font-light" style={{ fontSize: '24px', color: '#161616', fontWeight: 300 }}>{stat.value}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="overflow-hidden" style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
        {/* Table Header */}
        <div className="px-6 py-4 flex items-center justify-between gap-4" style={{ borderBottom: '1px solid #e0e0e0' }}>
          <h2 className="text-sm font-semibold" style={{ color: '#161616' }}>All Users</h2>
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-base" style={{ color: '#6f6f6f' }}>search</span>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search users…"
              className="pl-9 pr-4 text-sm"
              style={{ minHeight: '40px', border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', borderRadius: 0, outline: 'none' }}
            />
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16 text-gray-400">
            <svg className="animate-spin h-8 w-8 text-primary" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
            </svg>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead style={{ background: '#f4f4f4', borderBottom: '1px solid #e0e0e0' }}>
              <tr>
                {['User', 'Role', 'Projects', 'Status', 'Created', 'Actions'].map(col => (
                  <th key={col} className="px-6 py-3 text-xs font-semibold uppercase" style={{ color: '#525252', letterSpacing: '0.08em' }}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(user => (
                <tr key={user.id} className="group transition-colors" style={{ borderBottom: '1px solid #e0e0e0' }}
                  onMouseEnter={e => ((e.currentTarget as HTMLElement).style.background = '#edf5ff')}
                  onMouseLeave={e => ((e.currentTarget as HTMLElement).style.background = 'transparent')}
                >
                  {/* User */}
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 flex items-center justify-center text-sm font-semibold shrink-0" style={{ background: 'rgba(15,98,254,0.1)', color: 'var(--interactive)', borderRadius: 0 }}>
                        {user.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-normal" style={{ color: '#161616' }}>{user.name}</p>
                        <p className="text-xs lowercase" style={{ color: '#525252' }}>{user.email}</p>
                      </div>
                    </div>
                  </td>
                  {/* Role */}
                  <td className="px-6 py-4">
                    <span className="text-xs px-2.5 py-1 font-semibold uppercase" style={ROLE_BADGE_STYLE[user.role] || ROLE_BADGE_STYLE.viewer}>
                      {user.role}
                    </span>
                  </td>
                  {/* Projects */}
                  <td className="px-6 py-4">
                    <p className="text-xs max-w-[180px] truncate" title={user.projects || ''} style={{ color: '#525252' }}>
                      {user.projects || <span style={{ color: '#6f6f6f', fontStyle: 'italic' }}>None</span>}
                    </p>
                  </td>
                  {/* Status */}
                  <td className="px-6 py-4">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-medium" style={user.is_active ? { background: 'rgba(36,161,72,0.1)', color: '#24a148', borderRadius: 0 } : { background: 'rgba(218,30,40,0.1)', color: '#da1e28', borderRadius: 0 }}>
                      <span className="w-1.5 h-1.5" style={{ borderRadius: '50%', background: user.is_active ? '#24a148' : '#da1e28' }} />
                      {user.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  {/* Created */}
                  <td className="px-6 py-4 text-xs" style={{ color: '#525252' }}>
                    {new Date(user.created_at).toLocaleDateString()}
                  </td>
                  {/* Actions */}
                  <td className="px-6 py-4">
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => openEdit(user)}
                        className="p-1.5 transition-colors"
                        style={{ color: '#6f6f6f', background: 'transparent', border: 'none' }}
                        onMouseEnter={e => { e.currentTarget.style.color = 'var(--interactive)'; e.currentTarget.style.background = 'rgba(15,98,254,0.08)'; }}
                        onMouseLeave={e => { e.currentTarget.style.color = '#6f6f6f'; e.currentTarget.style.background = 'transparent'; }}
                        title="Edit user"
                      >
                        <span className="material-symbols-outlined text-base">edit</span>
                      </button>
                      <button
                        onClick={() => handleDeactivate(user)}
                        className="p-1.5 transition-colors"
                        style={{ color: '#6f6f6f', background: 'transparent', border: 'none' }}
                        onMouseEnter={e => { e.currentTarget.style.color = user.is_active ? '#da1e28' : '#24a148'; e.currentTarget.style.background = user.is_active ? 'rgba(218,30,40,0.08)' : 'rgba(36,161,72,0.08)'; }}
                        onMouseLeave={e => { e.currentTarget.style.color = '#6f6f6f'; e.currentTarget.style.background = 'transparent'; }}
                        title={user.is_active ? 'Deactivate' : 'Reactivate'}
                      >
                        <span className="material-symbols-outlined text-base">
                          {user.is_active ? 'person_off' : 'person_check'}
                        </span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-sm" style={{ color: '#6f6f6f' }}>
                    {search ? 'No users match your search' : 'No users found'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {/* Pagination info */}
        {!loading && filtered.length > 0 && (
          <div className="px-6 py-3 bg-surface-container-low border-t border-outline-variant text-xs text-gray-500">
            Showing {filtered.length} of {users.length} user{users.length !== 1 ? 's' : ''}
          </div>
        )}
      </div>

      {/* Modal */}
      {modalOpen && (
        <UserModal
          onClose={() => setModalOpen(false)}
          editUser={editUser}
          projects={projects}
          onSaved={loadData}
        />
      )}
    </div>
  );
}
