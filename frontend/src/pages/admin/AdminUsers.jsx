import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import api from '../../api/client';
import { formatDate } from '../../utils/formatters';
import { Toast } from '../../components/Modal';

export function AdminUsersPage() {
  const [response, setResponse] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('q') || '');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [toast, setToast] = useState('');
  const results = useRef(null);
  const pagination = useRef(null);
  const returnTo = useRef(null);

  const params = new URLSearchParams({ page, limit: 20 });
  if (search) params.set('search', search);
  if (role) params.set('role', role);
  if (status) params.set('status', status);
  const query = params.toString();
  const current = response?.query === query && response.refresh === refresh ? response : null;
  const { users, total, pages } = current?.data || {};
  const error = current?.error;

  // Rows and pagination disappear while loading. Keep a keyboard stop at
  // the results until the same action is available again.
  const holdFocus = () => {
    // Focus may have moved to another control while the PATCH was pending.
    const button = document.activeElement;
    if (!button?.id || !(results.current?.contains(button) || pagination.current?.contains(button))) return;
    returnTo.current = button.id;
    results.current.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!current || !returnTo.current) return;
    const target = document.getElementById(returnTo.current);
    returnTo.current = null;
    if (document.activeElement === results.current && target && !target.disabled) {
      target.focus();
    }
  }, [current]);

  useEffect(() => {
    let active = true;
    setResponse(null);
    api.get(`/admin/users?${query}`)
      .then(res => {
        if (active) setResponse({ query, refresh, data: res.data });
      })
      .catch(err => {
        if (active) setResponse({ query, refresh, error: err.response?.data?.message || 'Failed to load users' });
      });
    return () => { active = false; };
  }, [query, refresh]);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  const toggleStatus = async user => {
    const next = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await api.patch(`/admin/users/${user._id}/status`, { status: next });
      holdFocus();
      showToast(next === 'SUSPENDED' ? `${user.name} suspended` : `${user.name} reactivated`);
      setRefresh(value => value + 1);
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to update status');
    }
  };

  return (
    <div>
      <h1>Users {total > 0 && <span className="muted" style={{ fontSize: '1rem' }}>({total})</span>}</h1>
      {error && <div className="error-text" role="alert">{error}</div>}

      <div className="card" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: 2, minWidth: 180 }}>
          <label htmlFor="search">Search</label>
          <input id="search" value={search} onChange={e => { setPage(1); setSearch(e.target.value); }} placeholder="Name or email…" />
        </div>
        <div style={{ flex: 1, minWidth: 130 }}>
          <label htmlFor="role">Role</label>
          <select id="role" value={role} onChange={e => { setPage(1); setRole(e.target.value); }}>
            <option value="">All</option>
            <option value="FREELANCER">Freelancer</option>
            <option value="CLIENT">Client</option>
            <option value="ADMIN">Admin</option>
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 130 }}>
          <label htmlFor="status">Status</label>
          <select id="status" value={status} onChange={e => { setPage(1); setStatus(e.target.value); }}>
            <option value="">All</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>
      </div>

      <div className="card" role="region" aria-label="User results" tabIndex={-1}
        ref={results} onBlur={e => { if (e.target === e.currentTarget) returnTo.current = null; }}>
        {!users && !error && <div className="skeleton" role="status">Loading users…</div>}
        {users?.length === 0 && <div className="empty">No matches. Try another name or remove a filter.</div>}
        {!!users?.length && <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th></th></tr></thead>
          <tbody>
            {users.map(u => (
              <tr key={u._id}>
                <td data-label="Name">{u.name}</td>
                <td data-label="Email">{u.email}</td>
                <td data-label="Role">{u.role}</td>
                <td data-label="Status">
                  <span className={`badge ${u.status === 'ACTIVE' ? 'PAID' : 'VOID'}`}
                    style={u.status === 'ACTIVE' ? {} : {}}>{u.status}</span>
                </td>
                <td data-label="Joined">{formatDate(u.createdAt)}</td>
                <td data-label="Actions" style={{ textAlign: 'right' }}>
                  {u.role !== 'ADMIN' && (
                    <button
                      id={`user-status-${u._id}`}
                      className={u.status === 'ACTIVE' ? 'danger' : 'secondary'}
                      style={{ padding: '0.2rem 0.6rem' }}
                      onClick={() => toggleStatus(u)}>
                      {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>}
      </div>

      {pages > 1 && (
        <div ref={pagination} style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
          <button id="users-prev" className="secondary" disabled={page <= 1}
            onClick={() => { holdFocus(); setPage(p => p - 1); }}>← Prev</button>
          <span className="muted">Page {page} of {pages}</span>
          <button id="users-next" className="secondary" disabled={page >= pages}
            onClick={() => { holdFocus(); setPage(p => p + 1); }}>Next →</button>
        </div>
      )}

      <Toast message={toast} />
    </div>
  );
}
