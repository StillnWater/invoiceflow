import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate } from '../../utils/formatters';
import { StatusBadge } from '../../components/Modal';

export function MyInvoicesPage() {
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [invoices, setInvoices] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setInvoices(null);
    api.get('/invoices', { params: { page, limit: 100 }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setInvoices(data.invoices);
        setPages(data.pages);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err.response?.data?.message || 'Failed to load invoices');
      });
    return () => controller.abort();
  }, [page]);

  return (
    <div>
      <h1>My invoices</h1>
      {error ? (
        <div className="error-text" role="alert">{error}</div>
      ) : !invoices ? (
        <div className="muted">Loading invoices…</div>
      ) : invoices.length === 0 ? (
        <div className="empty">No invoices yet.</div>
      ) : (
        <div className="card">
          <table>
            <thead>
              <tr><th>Number</th><th>Issue date</th><th>Due date</th><th className="num">Total</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {invoices.map(inv => (
                <tr key={inv._id}>
                  <td><Link to={`/client/invoices/${inv._id}`}>{inv.number}</Link></td>
                  <td>{formatDate(inv.issueDate)}</td>
                  <td>
                    {formatDate(inv.dueDate)}{' '}
                    {inv.isOverdue && <span className="badge overdue">Overdue</span>}
                  </td>
                  <td className="num">{formatMoney(inv.total, inv.currency)}</td>
                  <td><StatusBadge status={inv.status} /></td>
                  <td><Link to={`/client/invoices/${inv._id}`}>View</Link></td>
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