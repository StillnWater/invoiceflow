import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate, statusLabel } from '../../utils/formatters';
import { StatusBadge } from '../../components/Modal';

const STATUSES = ['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'VOID'];

export function InvoicesPage() {
  const [invoices, setInvoices] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const params = new URLSearchParams({ page, limit: 10 });
    if (status) params.set('status', status);
    api.get(`/invoices?${params}`)
      .then(res => {
        setInvoices(res.data.invoices);
        setTotal(res.data.total);
        setPages(res.data.pages || 1);
      })
      .catch(err => setError(err.response?.data?.message || 'Failed to load invoices'));
  }, [page, status]);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <div className="topbar">
        <h1>Invoices {total > 0 && <span className="muted" style={{ fontSize: '1rem' }}>({total})</span>}</h1>
        <Link to="/freelancer/invoices/new" className="btn">New invoice</Link>
      </div>

      <div style={{ marginBottom: '1rem' }}>
        <label style={{ display: 'inline-block', marginRight: '0.5rem', margin: 0 }}>Status:</label>
        <select value={status} onChange={e => { setPage(1); setStatus(e.target.value); }} style={{ width: 'auto' }}>
          <option value="">All</option>
          {STATUSES.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
      </div>

      {error && <div className="error-text">{error}</div>}

      {invoices.length === 0 ? (
        <div className="empty">No invoices found. Create your first invoice.</div>
      ) : (
        <div className="card">
          <table>
            <thead>
              <tr><th>Number</th><th>Client</th><th>Issue date</th><th>Due date</th><th className="num">Total</th><th>Status</th></tr>
            </thead>
            <tbody>
              {invoices.map(inv => (
                <tr key={inv._id}>
                  <td><Link to={`/freelancer/invoices/${inv._id}`}>{inv.number}</Link></td>
                  <td>{inv.client?.name || '—'}</td>
                  <td>{formatDate(inv.issueDate)}</td>
                  <td>
                    {formatDate(inv.dueDate)}{' '}
                    {inv.isOverdue && <span className="badge overdue">Overdue</span>}
                  </td>
                  <td className="num">{formatMoney(inv.total, inv.currency)}</td>
                  <td><StatusBadge status={inv.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', marginTop: '1rem' }}>
          <button className="secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
          <span className="muted">Page {page} of {pages}</span>
          <button className="secondary" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next →</button>
        </div>
      )}
    </div>
  );
}