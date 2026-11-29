import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate } from '../../utils/formatters';

export function MyPaymentsPage() {
  const [payments, setPayments] = useState([]);
  const [error, setError] = useState('');
  const [totalPaid, setTotalPaid] = useState(0);

  useEffect(() => {
    api.get('/invoices?limit=100')
      .then(res => {
        // Collect payments across the client's invoices
        const invoices = res.data.invoices || [];
        return Promise.all(invoices.map(inv => api.get(`/invoices/${inv._id}/payments`)))
          .then(results => {
            const all = results.flatMap(r => r.data.payments || []).filter(p => p.status === 'COMPLETED');
            all.sort((a, b) => new Date(b.paidOn) - new Date(a.paidOn));
            setPayments(all);
            setTotalPaid(all.reduce((s, p) => s + p.amount, 0));
          });
      })
      .catch(err => setError(err.response?.data?.message || 'Failed to load payments'));
  }, []);

  return (
    <div>
      <h1>My payments</h1>
      {error && <div className="error-text">{error}</div>}

      <div className="kpi-row">
        <div className="kpi">
          <div className="label">Total paid</div>
          <div className="value">{formatMoney(totalPaid)}</div>
        </div>
      </div>

      {payments.length === 0 ? (
        <div className="empty">No payments recorded yet.</div>
      ) : (
        <div className="card">
          <table>
            <thead><tr><th>Date</th><th>Method</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {payments.map(p => (
                <tr key={p._id}>
                  <td>{formatDate(p.paidOn)}</td>
                  <td>{p.method.replace('_', ' ')}</td>
                  <td className="num">{formatMoney(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}