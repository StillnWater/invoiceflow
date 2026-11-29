import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate } from '../../utils/formatters';
import { Modal, StatusBadge, Toast } from '../../components/Modal';

const METHODS = ['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'OTHER'];

export function InvoiceDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [showPay, setShowPay] = useState(false);
  const [toast, setToast] = useState('');

  const load = useCallback(() => {
    api.get(`/invoices/${id}`)
      .then(res => setData(res.data))
      .catch(err => setError(err.response?.data?.message || 'Failed to load invoice'));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 3000); };

  if (error) return <div className="error-text">{error}</div>;
  if (!data) return <div className="empty">Loading…</div>;

  const { invoice, payments, ledgerEntries } = data;
  const chargeTotal = ledgerEntries.filter(e => e.type === 'CHARGE' && !e.reverses).reduce((s, e) => s + e.amount, 0);
  const paid = ledgerEntries.filter(e => e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses).reduce((s, e) => s + e.amount, 0);
  const balance = chargeTotal - paid;

  const send = async () => {
    try {
      await api.post(`/invoices/${id}/send`);
      showToast('Invoice sent — CHARGE posted to ledger');
      load();
    } catch (err) {
      showToast(err.response?.data?.message || 'Send failed');
    }
  };

  const voidInvoice = async () => {
    if (!window.confirm('Void this invoice? A REVERSAL will be posted. This cannot be undone.')) return;
    try {
      await api.post(`/invoices/${id}/void`);
      showToast('Invoice voided');
      load();
    } catch (err) {
      showToast(err.response?.data?.message || 'Void failed');
    }
  };

  const del = async () => {
    if (!window.confirm('Delete this draft?')) return;
    try {
      await api.delete(`/invoices/${id}`);
      navigate('/freelancer/invoices');
    } catch (err) {
      showToast(err.response?.data?.message || 'Delete failed');
    }
  };

  const downloadPdf = async () => {
    try {
      const res = await api.get(`/invoices/${id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${invoice.number}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast('PDF download failed');
    }
  };

  return (
    <div>
      <div className="topbar">
        <h1>{invoice.number} <StatusBadge status={invoice.status} /> {invoice.isOverdue && <span className="badge overdue">Overdue</span>}</h1>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button className="secondary" onClick={downloadPdf}>Download PDF</button>
          {invoice.status === 'DRAFT' && <>
            <Link to={`/freelancer/invoices/${id}/edit`} className="btn" style={{ textDecoration: 'none' }}>Edit</Link>
            <button onClick={send}>Send</button>
            <button className="danger" onClick={del}>Delete</button>
          </>}
          {['SENT', 'PARTIALLY_PAID'].includes(invoice.status) && <>
            <button onClick={() => setShowPay(true)}>Record payment</button>
            <button className="danger" onClick={voidInvoice}>Void</button>
          </>}
        </div>
      </div>

      <div className="card">
        <div className="form-row">
          <div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>BILLED TO</div>
            <strong>{invoice.client?.name}</strong><br />
            <span className="muted">{invoice.client?.email}{invoice.client?.company ? ` · ${invoice.client.company}` : ''}</span>
          </div>
          <div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>ISSUED</div>{formatDate(invoice.issueDate)}
            <div className="muted" style={{ fontSize: '0.8rem', marginTop: '0.5rem' }}>DUE</div>{formatDate(invoice.dueDate)}
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="muted" style={{ fontSize: '0.8rem' }}>TOTAL</div>
            <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{formatMoney(invoice.total, invoice.currency)}</div>
            {invoice.status !== 'DRAFT' && (
              <div className="muted">Balance due: <strong>{formatMoney(balance, invoice.currency)}</strong></div>
            )}
          </div>
        </div>
        {invoice.notes && <p className="muted" style={{ marginTop: '0.75rem' }}>Notes: {invoice.notes}</p>}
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
        <div style={{ textAlign: 'right', marginTop: '0.75rem' }}>
          <div className="muted">Subtotal: {formatMoney(invoice.subtotal, invoice.currency)}</div>
          <div className="muted">Tax ({invoice.taxRate}%): {formatMoney(invoice.taxAmount, invoice.currency)}</div>
          <strong>Total: {formatMoney(invoice.total, invoice.currency)}</strong>
        </div>
      </div>

      {invoice.status !== 'DRAFT' && (
        <>
          <div className="card">
            <h2>Payments</h2>
            {payments.length === 0 ? (
              <div className="empty">No payments recorded.</div>
            ) : (
              <table>
                <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="num">Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {payments.map(p => (
                    <tr key={p._id}>
                      <td>{formatDate(p.paidOn)}</td>
                      <td>{p.method.replace('_', ' ')}</td>
                      <td>{p.reference || '—'}</td>
                      <td className="num">{formatMoney(p.amount, invoice.currency)}</td>
                      <td>{p.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h2>Ledger entries (append-only)</h2>
            <table>
              <thead><tr><th>Date</th><th>Type</th><th>Direction</th><th className="num">Amount</th><th>Memo</th></tr></thead>
              <tbody>
                {ledgerEntries.map(e => (
                  <tr key={e._id} className={`ledger-row ${e.type}`}>
                    <td>{formatDate(e.createdAt)}</td>
                    <td>{e.type}</td>
                    <td>{e.direction}</td>
                    <td className="num">{formatMoney(e.amount, invoice.currency)}</td>
                    <td className="muted">{e.memo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted" style={{ fontSize: '0.8rem', marginTop: '0.5rem' }}>
              Entries are immutable — corrections are new entries, never edits.
            </p>
          </div>
        </>
      )}

      {showPay && (
        <RecordPaymentModal
          invoice={invoice}
          balance={balance}
          onClose={() => setShowPay(false)}
          onDone={(msg) => { setShowPay(false); showToast(msg); load(); }}
        />
      )}

      <Toast message={toast} />
    </div>
  );
}

function RecordPaymentModal({ invoice, balance, onClose, onDone }) {
  const [amount, setAmount] = useState((balance / 100).toFixed(2));
  const [method, setMethod] = useState('UPI');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Fresh UUID idempotency key per modal open (per submit below)
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.post(`/invoices/${invoice._id}/payments`, {
        amount: Math.round(Number(amount) * 100), // convert to paise
        method,
        reference,
        idempotencyKey,
      });
      if (res.status === 200 && res.data.message === 'Payment already recorded') {
        onDone('Payment already recorded (idempotent retry)');
      } else {
        onDone('Payment recorded');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Payment failed');
      setBusy(false);
    }
  };

  return (
    <Modal title={`Record payment — ${invoice.number}`} onClose={onClose}>
      <p className="muted">Balance due: <strong>{formatMoney(balance, invoice.currency)}</strong></p>
      {error && <div className="error-text">{error}</div>}
      <form onSubmit={handleSubmit}>
        <label>Amount (₹) *</label>
        <input type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required />
        <label>Method *</label>
        <select value={method} onChange={e => setMethod(e.target.value)}>
          {METHODS.map(m => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}
        </select>
        <label>Reference</label>
        <input value={reference} onChange={e => setReference(e.target.value)} placeholder="Transaction id (optional)" />
        <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem' }}>
          <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}