import { Receipt } from '../../components/InvoiceActivity';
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
        {error ? <div className="error-text" role="alert">{error}</div> : <div className="skeleton" role="status">Loading payments…</div>}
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
            <thead><tr><th>Invoice</th><th>Date</th><th>Method</th><th className="num">Amount</th><th>Receipt</th></tr></thead>
            <tbody>
              {payments.map(p => (
                <tr key={p._id}>
                  <td data-label="Invoice"><Link to={'/client/invoices/' + p.invoice}>View invoice</Link></td>
                  <td data-label="Date">{formatDate(p.paidOn)}</td>
                  <td data-label="Method">{p.method.replace('_', ' ')}</td>
                  <td data-label="Amount" className="num">{formatMoney(p.amount)}</td>
                  <td data-label="Receipt"><Receipt payment={p}/></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}