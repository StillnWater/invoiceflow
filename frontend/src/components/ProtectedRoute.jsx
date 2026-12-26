import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function RequireAuth({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="skeleton" role="status">Loading…</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children || <Outlet />;
}

// Role guard: renders children only if user's role is in `roles`, else home.
export function RequireRole({ roles, children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="skeleton" role="status">Loading…</div>;
  }

  if (!user || !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return children;
}