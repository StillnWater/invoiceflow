import { useEffect, useState } from 'react';
import api from '../../api/client';
import { formatMoney } from '../../utils/formatters';

export function AdminOverviewPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/admin/overview')
      .then(res => setData(res.data))
      .catch(err => setError(err.response?.data?.message || 'Failed to load overview'));
  }, []);

  if (error) return <div className="error-text">{error}</div>;
  if (!data) return <div className="empty">Loading overview…</div>;

  return (
    <div>
      <h1>Platform overview</h1>

      <div className="kpi-row">
        <div className="kpi"><div className="label">Total invoiced</div><div className="value">{formatMoney(data.totalInvoiced)}</div></div>
        <div className="kpi"><div className="label">Total collected</div><div className="value">{formatMoney(data.totalCollected)}</div></div>
        <div className="kpi">
          <div className="label">Users</div>
          <div className="value">{data.usersByRole.reduce((s, r) => s + r.count, 0)}</div>
        </div>
      </div>

      <div className="card">
        <h2>Users by role</h2>
        <table>
          <thead><tr><th>Role</th><th className="num">Count</th></tr></thead>
          <tbody>
            {data.usersByRole.map(r => (
              <tr key={r.role}><td>{r.role}</td><td className="num">{r.count}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Invoices by status</h2>
        {data.invoicesByStatus.length === 0 ? (
          <div className="empty">No invoices on the platform yet.</div>
        ) : (
          <table>
            <thead><tr><th>Status</th><th className="num">Count</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {data.invoicesByStatus.map(s => (
                <tr key={s.status}>
                  <td>{s.status.replace(/_/g, ' ')}</td>
                  <td className="num">{s.count}</td>
                  <td className="num">{formatMoney(s.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}