import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const HOME_BY_ROLE = {
  FREELANCER: '/freelancer',
  CLIENT: '/client',
  ADMIN: '/admin',
};

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = await login(email, password);
      navigate(HOME_BY_ROLE[user.role] || '/', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-brand"><span className="brand-mark" aria-hidden="true"><span/><span/></span>InvoiceFlow</div>
      <div className="card">
        <h1>Welcome back</h1>
        <p className="muted">Log in to your InvoiceFlow workspace.</p>
        {error && <div className="error-text" role="alert">{error}</div>}
        <form onSubmit={handleSubmit}>
          <label htmlFor="email">Email</label>
          <input placeholder="you@example.com" id="email" type="email" value={email} autoComplete="email"
            onChange={(e) => setEmail(e.target.value)} required />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" value={password} autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)} required />
          <div style={{ marginTop: '1rem' }}>
            <button type="submit" disabled={busy} style={{ width: '100%' }}>
              {busy ? 'Logging in…' : 'Log in'}
            </button>
          </div>
        </form>
        <p className="muted" style={{ marginTop: '1rem' }}>
          No account? <Link to="/register">Register</Link>
        </p>
      </div>
    </div>
  );
}