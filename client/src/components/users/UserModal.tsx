import { useState, useEffect, type FormEvent } from 'react';
import * as api from '../../api';
import type { User, Project, Role } from '../../types';

interface Props {
  onClose: () => void;
  editUser?: User | null;
  projects: Project[];
  onSaved: () => void;
}

const ROLES: Role[] = ['superuser', 'admin'];

const ROLE_INFO: Record<string, { label: string; color: string; capabilities: string[] }> = {
  superuser: {
    label: 'Super User',
    color: 'bg-orange-50 border-orange-200 text-orange-800',
    capabilities: [
      'Full system access',
      'Create & delete projects',
      'Configure Jira connections',
      'Manage all users',
      'View all dashboards',
    ],
  },
  admin: {
    label: 'Admin',
    color: 'bg-blue-50 border-blue-200 text-blue-800',
    capabilities: [
      'Configure Jira connections for assigned projects',
      'View & refresh assigned project dashboards',
      'Cannot create or delete projects',
      'Cannot manage users',
    ],
  },
};

export default function UserModal({ onClose, editUser, projects, onSaved }: Props) {
  const [name, setName] = useState(editUser?.name || '');
  const [email, setEmail] = useState(editUser?.email || '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>(editUser?.role || 'admin');
  const [selectedProjectIds, setSelectedProjectIds] = useState<number[]>(() => {
    if (editUser?.project_ids) {
      return editUser.project_ids.split(',').map(Number).filter(Boolean);
    }
    return [];
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function toggleProject(id: number) {
    setSelectedProjectIds(prev =>
      prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (editUser) {
        await api.updateUser(editUser.id, {
          name, email, role, projectIds: selectedProjectIds,
          ...(password ? { password } : {})
        });
      } else {
        if (!password) { setError('Password is required'); setSaving(false); return; }
        await api.createUser({ name, email, password, role, projectIds: selectedProjectIds });
      }
      onSaved();
      onClose();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Failed to save user');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-xl shadow-level-3 w-full max-w-md mx-4 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="text-sm font-semibold text-on-surface">
            {editUser ? 'Edit User' : 'Add New User'}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="px-3 py-2 bg-red-50 border border-red-200 rounded text-sm text-error">{error}</div>
          )}

          <div>
            <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">Full Name</label>
            <input
              type="text" value={name} onChange={e => setName(e.target.value)} required
              className="w-full border border-outline-variant rounded-lg px-3 py-2.5 text-body-base focus:ring-2 focus:ring-primary focus:border-primary bg-white"
            />
          </div>

          <div>
            <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">Email</label>
            <input
              type="email" value={email} onChange={e => setEmail(e.target.value)} required
              className="w-full border border-outline-variant rounded-lg px-3 py-2.5 text-body-base focus:ring-2 focus:ring-primary focus:border-primary bg-white"
            />
          </div>

          <div>
            <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">
              Password {editUser && <span className="normal-case font-normal">(leave blank to keep)</span>}
            </label>
            <input
              type="password" value={password} onChange={e => setPassword(e.target.value)}
              required={!editUser}
              className="w-full border border-outline-variant rounded-lg px-3 py-2.5 text-body-base focus:ring-2 focus:ring-primary focus:border-primary bg-white"
            />
          </div>

          <div>
            <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">Role</label>
            <select
              value={role} onChange={e => setRole(e.target.value as Role)}
              className="w-full border border-outline-variant rounded-lg px-3 py-2.5 text-body-base focus:ring-2 focus:ring-primary focus:border-primary bg-white"
            >
              {ROLES.map(r => (
                <option key={r} value={r}>{ROLE_INFO[r].label}</option>
              ))}
            </select>
            {ROLE_INFO[role] && (
              <div className={`mt-2 border rounded-lg px-3 py-2.5 ${ROLE_INFO[role].color}`}>
                <p className="text-[10px] font-bold uppercase tracking-wider mb-1.5 opacity-70">Permissions</p>
                <ul className="space-y-0.5">
                  {ROLE_INFO[role].capabilities.map(c => (
                    <li key={c} className="flex items-start gap-1.5 text-[11px]">
                      <span className="material-symbols-outlined text-[12px] mt-0.5 flex-shrink-0">
                        {c.startsWith('Cannot') ? 'block' : 'check_circle'}
                      </span>
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div>
            <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-2 text-xs">Assign Projects</label>
            <div className="space-y-2 max-h-36 overflow-y-auto border border-outline-variant rounded-lg p-3 bg-surface-container-low">
              {projects.map(p => (
                <label key={p.id} className="flex items-center gap-2.5 cursor-pointer text-sm text-on-surface hover:text-primary">
                  <input
                    type="checkbox"
                    checked={selectedProjectIds.includes(p.id)}
                    onChange={() => toggleProject(p.id)}
                    className="accent-primary w-4 h-4"
                  />
                  {p.name}
                </label>
              ))}
              {projects.length === 0 && <p className="text-xs text-gray-400">No projects available</p>}
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="submit" disabled={saving}
              className="flex-1 bg-primary text-white py-2.5 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {saving ? (
                <><svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/></svg>Saving…</>
              ) : (editUser ? 'Save Changes' : 'Create User')}
            </button>
            <button
              type="button" onClick={onClose}
              className="px-4 py-2.5 border border-outline-variant rounded-lg text-sm text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
