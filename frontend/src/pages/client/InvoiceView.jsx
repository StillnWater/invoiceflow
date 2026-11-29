import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate } from '../../utils/formatters';
import { StatusBadge, Toast } from '../../components/Modal';

export function InvoiceViewPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    api.get(`/invoices/${id}`)
      .then(res => setData(res.data))
      .catch(err => setError(err.response?.data?.message || 'Failed to load invoice'));
  }, [id]);

  const downloadPdf = async () => {
    try {
      const res = await api.get(`/invoices/${id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${data.invoice.number}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setToast('PDF download failed');
      setTimeout(() => setToast(''), 3000);
    }
  };

  if (error) return <div className="error-text">{error}</div>;
  if (!data) return <div className="empty">Loading…</div>;

  const { invoice, payments, ledgerEntries } = data;
  const chargeTotal = ledgerEntries.filter(e => e.type === 'CHARGE' && !e.reverses).reduce((s, e) => s + e.amount, 0);
  const paid = ledgerEntries.filter(e => e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses).reduce((s, e) => s + e.amount, 0);

  return (
    <div>
      <div className="topbar">
        <h1>{invoice.number} <StatusBadge status={invoice.status} /></h1>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <button className="secondary" onClick={downloadPdf}>Download PDF</button>
          <Link to="/client">← All invoices</Link>
        </div>
      </div>

      <div className="card">
        <div className="form-row">
          <div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>FROM</div>
            <strong>{invoice.freelancer?.name}</strong><br />
            <span className="muted">{invoice.freelancer?.email}</span>
          </div>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>DUE</div>{formatDate(invoice.dueDate)}
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="muted" style={{ fontSize: '0.8rem' }}>TOTAL</div>
            <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{formatMoney(invoice.total, invoice.currency)}</div>
            <div className="muted">Balance due: <strong>{formatMoney(chargeTotal - paid, invoice.currency)}</strong></div>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Items</h2>
        <table>
          <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {invoice.items.map((it, i) => (
              <tr key={i}>
                <td>{it.description}</td>
                <td className="num">{it.quantity}</td>
                <td className="num">{formatMoney(it.unitPrice, invoice.currency)}</td>
                <td className="num">{formatMoney(Math.round(it.quantity * it.unitPrice), invoice.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Payment history</h2>
        {payments.length === 0 ? (
          <div className="empty">No payments recorded yet.</div>
        ) : (
          <table>
            <thead><tr><th>Date</th><th>Method</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {payments.filter(p => p.status === 'COMPLETED').map(p => (
                <tr key={p._id}>
                  <td>{formatDate(p.paidOn)}</td>
                  <td>{p.method.replace('_', ' ')}</td>
                  <td className="num">{formatMoney(p.amount, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Toast message={toast} />
    </div>
  );
}