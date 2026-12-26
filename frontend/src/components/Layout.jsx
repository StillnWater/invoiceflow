import { useWorkspace } from '../context/Workspace';
import { WorkspaceTools } from './WorkspaceTools';
import { currencies } from '../utils/currency';
import { useState } from 'react';
import { LayoutDashboard, FileText, Users, Wallet, Receipt, ChartColumn, PanelLeft, LogOut, Moon, Sun } from 'lucide-react';
import { NavLink, Outlet, useNavigate, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const NAV = {
  FREELANCER: [
    { to: '/freelancer', label: 'Dashboard', Icon: LayoutDashboard, end: true },
    { to: '/freelancer/invoices', label: 'Invoices', Icon: FileText },
    { to: '/freelancer/clients', label: 'Clients', Icon: Users },
    { to: '/freelancer/payments', label: 'Payments', Icon: Wallet },
    { to: '/freelancer/expenses', label: 'Expenses', Icon: Receipt },
    { to: '/freelancer/reports', label: 'Reports', Icon: ChartColumn },
  ],
  CLIENT: [
    { to: '/client', label: 'My Invoices', Icon: FileText, end: true },
    { to: '/client/payments', label: 'My Payments', Icon: Wallet },
  ],
  ADMIN: [
    { to: '/admin', label: 'Overview', Icon: LayoutDashboard, end: true },
    { to: '/admin/users', label: 'Users', Icon: Users },
    { to: '/admin/audit', label: 'Audit history', Icon: FileText },
  ],
};

const getInitials = (name = '') =>
  name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('');

export function Layout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { currency, switchCurrency, shared, owner, permissions } = useWorkspace();
  const [collapsed, setCollapsed] = useState(false);
  const { pathname, search } = useLocation();
  const filterKey = ['/admin/users', '/freelancer/expenses'].includes(pathname) ? search : '';
  if (pathname.split('/')[1] !== user.role.toLowerCase()) return <Navigate to="/" replace/>;
  const links = NAV[user?.role] || [];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className={collapsed ? 'layout collapsed' : 'layout'}>
      <a className="skip" href="#content">Skip to content</a>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><span /><span /></span>
          <span className="nav-copy">InvoiceFlow</span>
        </div>
        <div className="nav-section-label">Workspace</div>
        <nav aria-label="Primary navigation">
          {links.map(l => (
            <NavLink title={l.label} aria-label={l.label} key={l.to} to={l.to} end={l.end}
              className={({ isActive }) => (isActive ? 'active' : '')}>
              <l.Icon size={18}/><span className="nav-copy">{l.label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
      <main id="content" className="main" tabIndex={-1}>
        <header className="app-topbar">
          <button className="secondary collapse" aria-label="Toggle sidebar" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
            <PanelLeft size={18}/>
          </button>
          <WorkspaceTools links={links}/>
          <select className="currency-select" aria-label="Workspace currency" value={currency}
            onChange={e => switchCurrency(e.target.value)}>
            {currencies.map(c => <option key={c}>{c}</option>)}
          </select>
          <button className="secondary theme-toggle" onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
            {theme === 'dark' ? <Sun/> : <Moon/>}
          </button>
          <div className="account-block">
            <span className="user-avatar" aria-hidden="true">{getInitials(user?.name)}</span>
            <div className="account-copy">
              <strong>{user?.name}</strong>
              <span className="muted">{user?.role?.toLowerCase()}</span>
            </div>
          </div>
          <button className="secondary logout-button" aria-label="Log out" title="Log out" onClick={handleLogout}><LogOut size={17}/></button>
        </header>
        {shared && <p className="shared-note">{owner.name} · {permissions.join(', ') || 'Read only'}</p>}
        <Outlet key={currency + pathname + filterKey} context={{ switchCurrency }} />
      </main>
    </div>
  );
}
