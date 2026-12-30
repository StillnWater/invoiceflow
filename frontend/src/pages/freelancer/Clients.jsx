import { useWorkspace } from '../../context/Workspace';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../api/client';
import { Modal, ModalTrigger, Toast } from '../../components/Modal';

const EMPTY_FORM = { name: '', email: '', company: '', address: '', phone: '', createLogin: false };

export function ClientsPage() {
  const { can } = useWorkspace();
  const [search, setSearch] = useSearchParams();
  // Filter identity changes only on selection; request identity also changes on refresh.
  const [query, setQuery] = useState({ filter: { archived: false } });
  const [response, setResponse] = useState(null);
  const current = response?.query === query ? response : null;
  // Keep the existing table mounted only while refreshing the same selected filter.
  const clients = response?.query.filter === query.filter ? response.clients : null;
  const loadError = current?.error;
  const filterRef = useRef(null);
  const tableRef = useRef(null);
  const previousFocus = useRef(null);

  useLayoutEffect(() => {
    const focused = previousFocus.current;
    previousFocus.current = null;
    if (focused && !focused.isConnected && document.activeElement === document.body) {
      filterRef.current?.focus();
    }
  }, [response]);
  const [modal, setModal] = useState(null); // null | {mode:'add'} | {mode:'edit', client}
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [tempPassword, setTempPassword] = useState(null);

  // Functional refresh uses the latest selected filter even if a save finishes later.
  const load = () => setQuery(previous => ({ ...previous }));

  useEffect(() => {
    const controller = new AbortController();
    const commit = result => {
      if (controller.signal.aborted) return;
      const focused = document.activeElement;
      previousFocus.current = tableRef.current?.contains(focused) ? focused : null;
      setResponse({ query, ...result });
    };
    api.get(`/clients?archived=${query.filter.archived}`, { signal: controller.signal })
      .then(res => commit({ clients: res.data.clients }))
      .catch(err => commit({ error: err.response?.data?.message || 'Failed to load clients' }));
    return () => controller.abort();
  }, [query]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const openAdd = () => { setForm(EMPTY_FORM); setError(''); setModal({ mode: 'add' }); };
  useEffect(() => {
    if (can('clients') && search.get('add') === '1') {
      setModal({ mode: 'add' });
      setSearch({}, { replace: true });
    }
  }, [search, setSearch]);

  const openEdit = (client) => {
    setForm({
      name: client.name, email: client.email, company: client.company || '',
      address: client.address || '', phone: client.phone || '', createLogin: false,
    });
    setError('');
    setModal({ mode: 'edit', client });
  };

  const set = (k) => (e) =>
    setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      if (modal.mode === 'add') {
        const res = await api.post('/clients', form);
        if (res.data.tempPassword) {
          setTempPassword({ email: res.data.client.email, password: res.data.tempPassword });
        }
        showToast('Client created');
      } else {
        const { createLogin, ...update } = form;
        await api.put(`/clients/${modal.client._id}`, update);
        showToast('Client updated');
      }
      setModal(null);
      load();
    } catch (err) {
      setError(err.response?.data?.message || 'Save failed');
    }
  };

  const toggleArchive = async (client) => {
    await api.patch(`/clients/${client._id}/archive`, { archived: !client.archived });
    showToast(client.archived ? 'Client unarchived' : 'Client archived');
    load();
  };

  return (
    <div>
      <div className="topbar">
        <h1>Clients</h1>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <label style={{ margin: 0 }}>
            <input type="checkbox" ref={filterRef} checked={query.filter.archived} onChange={e => setQuery({ filter: { archived: e.target.checked } })} style={{ width: 'auto' }} />
            {' '}Show archived
          </label>
          {can('clients') && <ModalTrigger onClick={openAdd}>Add client</ModalTrigger>}
        </div>
      </div>

      {loadError && <div role="alert" className="error-text">{loadError}</div>}
      {!current && clients && <div role="status" className="muted">Refreshing clients…</div>}
      {!clients ? (loadError ? null : <div role="status" className="skeleton">Loading clients…</div>) : clients.length === 0 ? (
        <div className="empty">No clients yet. Click “Add client” to create one.</div>
      ) : (
        <div className="card">
          <table ref={tableRef}>
            <thead>
              <tr><th>Name</th><th>Email</th><th>Company</th><th>Login</th><th></th></tr>
            </thead>
            <tbody>
              {clients.map(c => (
                <tr key={c._id}>
                  <td data-label="Name"><Link to={'/freelancer/clients/' + c._id}>{c.name}</Link></td>
                  <td data-label="Email">{c.email}</td>
                  <td data-label="Company">{c.company || '—'}</td>
                  <td data-label="Login">{c.user ? '✓' : '—'}</td>
                  <td data-label="Actions" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <Link to={`/freelancer/clients/${c._id}/statement`}>Statement</Link>{can('clients') && <>{' | '}
                    <ModalTrigger className="secondary" style={{ padding: '0.2rem 0.6rem' }} onClick={() => openEdit(c)}>Edit</ModalTrigger>{' '}
                    <button className="secondary" style={{ padding: '0.2rem 0.6rem' }} onClick={() => toggleArchive(c)}>
                      {c.archived ? 'Unarchive' : 'Archive'}
                    </button></>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal && (
        <Modal title={modal.mode === 'add' ? 'Add client' : 'Edit client'} onClose={() => setModal(null)}>
          {error && <div className="error-text" role="alert">{error}</div>}
          <form onSubmit={handleSubmit}>
            <label htmlFor="name">Name *</label>
            <input id="name" value={form.name} onChange={set('name')} required />
            <label htmlFor="email">Email *</label>
            <input id="email" type="email" value={form.email} onChange={set('email')} required />
            <div className="form-row">
              <div>
                <label htmlFor="company">Company</label>
                <input id="company" value={form.company} onChange={set('company')} />
              </div>
              <div>
                <label htmlFor="phone">Phone</label>
                <input id="phone" value={form.phone} onChange={set('phone')} />
              </div>
            </div>
            <label htmlFor="address">Address</label>
            <textarea id="address" rows={2} value={form.address} onChange={set('address')} />
            {modal.mode === 'add' && (
              <label style={{ marginTop: '1rem' }}>
                <input type="checkbox" checked={form.createLogin} onChange={set('createLogin')} style={{ width: 'auto' }} />
                {' '}Create client login (temp password shown once)
              </label>
            )}
            <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem' }}>
              <button type="submit">Save</button>
              <button type="button" className="secondary" onClick={() => setModal(null)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}

      {tempPassword && (
        <Modal title="Client login created" onClose={() => setTempPassword(null)}>
          <p>A temporary password was generated for <strong>{tempPassword.email}</strong>:</p>
          <p style={{ fontSize: '1.2rem', fontWeight: 700, margin: '0.75rem 0' }}>{tempPassword.password}</p>
          <p className="muted">Show this to your client now — it will not be displayed again.</p>
          <button onClick={() => setTempPassword(null)}>Done</button>
        </Modal>
      )}

      <Toast message={toast} />
    </div>
  );
}