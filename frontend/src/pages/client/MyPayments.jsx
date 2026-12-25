import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { loadClientPayments } from '../../api/clientPayments';
import { formatMoney, formatDate } from '../../utils/formatters';

export function MyPaymentsPage() {
  const [payments, setPayments] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    loadClientPayments(controller.signal)
      .then(all => {
        if (!controller.signal.aborted) setPayments(all);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load the full payment history. Please reload.');
      });
    return () => controller.abort();
  }, []);

  if (!payments) {
    return (
      <div>
        <h1>My payments</h1>
        {error ? <div className="error-text" role="alert">{error}</div> : <div className="muted">Loading payments…</div>}
      </div>
    );
  }

  const totalPaid = payments.reduce((sum, payment) => sum + payment.amount, 0);

  return (
    <div>
      <h1>My payments</h1>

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