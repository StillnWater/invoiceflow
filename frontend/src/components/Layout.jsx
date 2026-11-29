import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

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

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const links = NAV[user?.role] || [];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">InvoiceFlow</div>
        <nav>
          {links.map(l => (
            <NavLink key={l.to} to={l.to} end={l.end}
              className={({ isActive }) => (isActive ? 'active' : '')}>
              {l.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="main">
        <div className="topbar">
          <div>
            <strong>{user?.name}</strong>{' '}
            <span className="muted">({user?.role?.toLowerCase()})</span>
          </div>
          <button className="secondary" onClick={handleLogout}>Log out</button>
        </div>
        <Outlet />
      </main>
    </div>
  );
}