import { GstSummary } from '../../components/Gst';
import { Receipt, InvoiceActivity, PayInvoice } from '../../components/InvoiceActivity';
import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate, toPaise, lineAmountPaise } from '../../utils/formatters';
import { ledgerBalance } from '../../utils/ledger';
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

  if (error) return <div className="error-text" role="alert">{error}</div>;
  if (!data) return <div className="skeleton" role="status">Loading…</div>;

  const { invoice, payments, ledgerEntries } = data;
  const balance = ledgerBalance(ledgerEntries);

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
            <strong>{invoice.seller?.name || invoice.freelancer?.name}</strong><br />
            <span className="muted">{invoice.freelancer?.email}</span>
          </div>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>DUE</div>{formatDate(invoice.dueDate)}
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="muted" style={{ fontSize: '0.8rem' }}>TOTAL</div>
            <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{formatMoney(invoice.total, invoice.currency)}</div>
            <div className="muted">Balance due: <strong>{formatMoney(balance, invoice.currency)}</strong></div>
          </div>
        </div>
      </div>

      <PayInvoice data={data} balance={balance}/>
      <div className="card">
        <h2>Items</h2>
        <GstSummary invoice={invoice}/>
        <table>
          <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {invoice.items.map((it, i) => (
              <tr key={i}>
                <td data-label="Description">{it.description}</td>
                <td data-label="Qty" className="num">{it.quantity}</td>
                <td data-label="Unit price" className="num">{formatMoney(toPaise(it.unitPrice), invoice.currency)}</td>
                <td data-label="Amount" className="num">{formatMoney(lineAmountPaise(it.quantity, it.unitPrice), invoice.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>Subtotal: {formatMoney(invoice.subtotal, invoice.currency)}</p>
        {!!invoice.discountRate && <p>Discount ({invoice.discountRate}%): −{formatMoney(invoice.discountAmount, invoice.currency)}</p>}
        <p>Tax ({invoice.taxRate}%): {formatMoney(invoice.taxAmount, invoice.currency)}</p>
        {invoice.terms && <p>Payment terms: {invoice.terms}</p>}
        {invoice.notes && <p>Notes: {invoice.notes}</p>}
      </div>

      <div className="card">
        <h2>Payment history</h2>
        {!payments.some(p => p.status === 'COMPLETED') ? (
          <div className="empty">No payments recorded yet.</div>
        ) : (
          <table>
            <thead><tr><th>Date</th><th>Method</th><th className="num">Amount</th><th>Receipt</th></tr></thead>
            <tbody>
              {payments.filter(p => p.status === 'COMPLETED').map(p => (
                <tr key={p._id}>
                  <td data-label="Date">{formatDate(p.paidOn)}</td>
                  <td data-label="Method">{p.method.replace('_', ' ')}</td>
                  <td data-label="Amount" className="num">{formatMoney(p.amount, invoice.currency)}</td>
                  <td data-label="Receipt"><Receipt payment={p}/></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <InvoiceActivity data={data}/>
      <Toast message={toast} />
    </div>
  );
}
