import { NavLink } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

const navItems = [
  { to: '/', icon: 'dashboard', label: 'Dashboard', roles: ['superuser', 'admin', 'viewer'] as const },
  { to: '/pr-data', icon: 'merge', label: 'PR Data', roles: ['superuser', 'admin', 'viewer'] as const },
  { to: '/analytics', icon: 'bar_chart_4_bars', label: 'Analytics', roles: ['superuser'] as const },
  { to: '/projects', icon: 'folder_open', label: 'Projects', roles: ['superuser', 'admin'] as const },
  { to: '/users', icon: 'group', label: 'Users', roles: ['superuser'] as const },
];

export default function Sidebar() {
  const { isRole } = useAuth();

  return (
    <aside className="fixed left-0 top-0 w-64 h-full pt-16 z-30 flex flex-col" style={{ background: '#161616', borderRight: '1px solid #393939' }}>
      <nav className="flex-1 py-2">
        {navItems
          .filter(item => isRole(...item.roles))
          .map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex items-center px-5 py-3 border-l-4 transition-all text-sm font-normal ${
                  isActive
                    ? 'border-l-[var(--interactive)] text-white'
                    : 'border-transparent text-[#c6c6c6] hover:bg-[#262626] hover:text-white'
                }`
              }
              style={({ isActive }) => isActive ? { background: '#262626', borderLeftColor: 'var(--interactive)' } : {}}
            >
              <span className="material-symbols-outlined mr-3 text-xl">{item.icon}</span>
              <span>{item.label}</span>
            </NavLink>
          ))}
      </nav>

      <div className="p-4" style={{ borderTop: '1px solid #393939' }}>
        <p className="text-xs text-center" style={{ color: '#6f6f6f' }}>CR-Reporting v1.0</p>
      </div>
    </aside>
  );
}
