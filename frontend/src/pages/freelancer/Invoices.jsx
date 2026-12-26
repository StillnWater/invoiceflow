import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate, statusLabel } from '../../utils/formatters';
import { StatusBadge } from '../../components/Modal';

const STATUSES = ['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'VOID'];

export function InvoicesPage() {
  const [query, setQuery] = useState({ page: 1, status: '' });
  const [result, setResult] = useState(null);
  const { page, status } = query;
  // Results belong to one specific request, even when a filter is revisited.
  const current = result?.query === query ? result : null;
  const { invoices = [], total = 0, pages = 1, error = '' } = current || {};
  const loading = !current;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const params = new URLSearchParams({ page: query.page, limit: 10 });
    if (query.status) params.set('status', query.status);
    api.get(`/invoices?${params}`, { signal: controller.signal })
      .then(res => {
        if (active) setResult({
          query,
          invoices: res.data.invoices,
          total: res.data.total,
          pages: res.data.pages || 1,
        });
      })
      .catch(err => {
        if (active) setResult({ query, error: err.response?.data?.message || 'Failed to load invoices' });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [query]);

  return (
    <div>
      <div className="topbar">
        <h1>Invoices {total > 0 && <span className="muted" style={{ fontSize: '1rem' }}>({total})</span>}</h1>
        <Link to="/freelancer/invoices/new" className="btn">New invoice</Link>
      </div>

      <div style={{ marginBottom: '1rem' }}>
        <label htmlFor="invoice-status" style={{ display: 'inline-block', marginRight: '0.5rem', margin: 0 }}>Status:</label>
        <select id="invoice-status" value={status} onChange={e => setQuery({ page: 1, status: e.target.value })} style={{ width: 'auto' }}>
          <option value="">All</option>
          {STATUSES.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
      </div>

      {loading ? (
        <div className="empty" role="status">Loading invoices...</div>
      ) : error ? (
        <div className="error-text" role="alert">{error}</div>
      ) : invoices.length === 0 ? (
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
          <button className="secondary" disabled={page <= 1} onClick={() => setQuery(q => ({ ...q, page: Math.max(1, q.page - 1) }))}>← Prev</button>
          <span className="muted">Page {page} of {pages}</span>
          <button className="secondary" disabled={page >= pages} onClick={() => setQuery(q => ({ ...q, page: Math.min(pages, q.page + 1) }))}>Next →</button>
        </div>
      )}
    </div>
  );
}