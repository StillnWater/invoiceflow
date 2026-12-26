import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const NAV = {
  FREELANCER: [
    { to: '/freelancer', label: 'Dashboard', end: true },
    { to: '/freelancer/invoices', label: 'Invoices' },
    { to: '/freelancer/clients', label: 'Clients' },
  ],
  CLIENT: [
    { to: '/client', label: 'My Invoices', end: true },
    { to: '/client/payments', label: 'My Payments' },
  ],
  ADMIN: [
    { to: '/admin', label: 'Overview', end: true },
    { to: '/admin/users', label: 'Users' },
  ],
};

const getInitials = (name = '') =>
  name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('');

export function Layout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const links = NAV[user?.role] || [];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><span /><span /></span>
          <span>InvoiceFlow</span>
        </div>
        <div className="nav-section-label">Workspace</div>
        <nav aria-label="Primary navigation">
          {links.map(l => (
            <NavLink key={l.to} to={l.to} end={l.end}
              className={({ isActive }) => (isActive ? 'active' : '')}>
              {l.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="main" tabIndex={-1}>
        <header className="app-topbar">
          <button
            className="secondary theme-toggle"
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20.5 15.3A8.5 8.5 0 0 1 8.7 3.5 8.7 8.7 0 1 0 20.5 15.3Z" />
              </svg>
            )}
            <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>
          <div className="account-block">
            <span className="user-avatar" aria-hidden="true">{getInitials(user?.name)}</span>
            <div className="account-copy">
              <strong>{user?.name}</strong>
              <span className="muted">{user?.role?.toLowerCase()}</span>
            </div>
          </div>
          <button className="secondary logout-button" onClick={handleLogout}>Log out</button>
        </header>
        <Outlet />
      </main>
    </div>
  );
}
