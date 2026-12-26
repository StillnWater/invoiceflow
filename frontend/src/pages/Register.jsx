import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function RegisterPage() {
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'FREELANCER' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { register } = useAuth();
  const navigate = useNavigate();

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await register(form.name, form.email, form.password, form.role);
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-brand"><span className="brand-mark" aria-hidden="true"><span/><span/></span>InvoiceFlow</div>
      <div className="card">
        <h1>Create your account</h1>
        <p className="muted">Choose how you’ll use InvoiceFlow.</p>
        {error && <div className="error-text" role="alert">{error}</div>}
        <form onSubmit={handleSubmit}>
          <label htmlFor="name">Name</label>
          <input id="name" value={form.name} onChange={set('name')} required />
          <label htmlFor="email">Email</label>
          <input placeholder="you@example.com" id="email" type="email" value={form.email} onChange={set('email')} required />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" value={form.password} onChange={set('password')}
            minLength={6} required />
          <label htmlFor="role">I am a</label>
          <select id="role" value={form.role} onChange={set('role')}>
            <option value="FREELANCER">Freelancer</option>
            <option value="CLIENT">Client</option>
          </select>
          <div style={{ marginTop: '1rem' }}>
            <button type="submit" disabled={busy} style={{ width: '100%' }}>
              {busy ? 'Creating…' : 'Register'}
            </button>
          </div>
        </form>
        <p className="muted" style={{ marginTop: '1rem' }}>
          Already registered? <Link to="/login">Log in</Link>
        </p>
      </div>
    </div>
  );
}