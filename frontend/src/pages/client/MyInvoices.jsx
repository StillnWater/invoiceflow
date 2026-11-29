import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate } from '../../utils/formatters';
import { StatusBadge } from '../../components/Modal';

export function MyInvoicesPage() {
  const [invoices, setInvoices] = useState([]);
  const [error, setError] = useState('');
  const [outstanding, setOutstanding] = useState(0);

  useEffect(() => {
    api.get('/invoices?limit=100')
      .then(res => {
        setInvoices(res.data.invoices);
        // Outstanding = balance of SENT / PARTIALLY_PAID invoices (balance not in list API;
        // for the client view we show totals of unpaid statuses as an approximation)
      })
      .catch(err => setError(err.response?.data?.message || 'Failed to load invoices'));
  }, []);

  return (
    <div>
      <h1>My invoices</h1>
      {error && <div className="error-text">{error}</div>}

      {invoices.length === 0 ? (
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
    </div>
  );
}