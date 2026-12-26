import { useState } from 'react';
import { Download } from 'lucide-react';
import api from '../api/client';
import { formatDate, formatMoney } from '../utils/formatters';

export function Receipt({ payment }) {
  const [error, setError] = useState(false);
  async function download() {
    try {
      setError(false);
      const { data } = await api.get('/payments/' + payment._id + '/receipt', { responseType: 'blob' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(data);
      link.download = 'Receipt-' + payment._id + '.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch { setError(true); }
  }
  if (payment.status !== 'COMPLETED') return null;
  return <span><button type="button" className="secondary receipt" onClick={download}><Download size={14}/>Receipt</button>
    {error && <small role="alert">Receipt unavailable</small>}</span>;
}

export function InvoiceActivity({ data, refresh }) {
  const { invoice, ledgerEntries, mailReady } = data;
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const events = [{ date: invoice.createdAt || invoice.issueDate, title: 'Draft created' }];
  for (const e of ledgerEntries) {
    events.push({ date: e.createdAt, title: e.type === 'CHARGE' ? 'Invoice sent' :
      e.type === 'PAYMENT' ? 'Payment received' : e.direction === 'CREDIT' ? 'Invoice voided' : 'Payment reversed',
      amount: formatMoney(e.amount, invoice.currency) });
  }
  for (const date of invoice.reminderDates || []) events.push({ date, title: 'Reminder emailed' });
  async function toggle() {
    setBusy(true);
    try {
      await api.patch('/invoices/' + invoice._id + '/reminders', { enabled: !invoice.reminders });
      setMessage(invoice.reminders ? 'Reminders stopped' : 'Reminders enabled');
      refresh();
    } catch (err) { setMessage(err.response?.data?.message || 'Could not update reminders'); }
    finally { setBusy(false); }
  }
  return <section className="card">
    <h2>Invoice activity</h2>
    {refresh && ['SENT','PARTIALLY_PAID'].includes(invoice.status) && <div className="reminder-setting">
      <div><strong>Email reminders</strong>
        <p className="muted">{mailReady ? '3 days before, on the due date, then 1 and 7 days after while unpaid.' : 'Email delivery is not configured.'}</p>
        <small role="status">{message}</small>
      </div>
      <button className="secondary" disabled={busy || (!mailReady && !invoice.reminders)} onClick={toggle}>
        {invoice.reminders ? 'Stop reminders' : 'Enable reminders'}
      </button>
    </div>}
    <ol className="history">{events.sort((a,b) => new Date(b.date) - new Date(a.date)).map((event, i) =>
      <li key={i}><span>{event.title}<small>{event.date && new Date(event.date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</small></span>
        <strong>{event.amount}</strong></li>)}</ol>
  </section>;
}

let checkoutScript;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  if (!checkoutScript) checkoutScript = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = resolve;
    script.onerror = () => { checkoutScript = null; reject(new Error('Checkout unavailable')); };
    document.head.appendChild(script);
  });
  return checkoutScript;
}

export function PayInvoice({ data, balance }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { invoice, options = {} } = data;
  const path = '/invoices/' + invoice._id;
  async function start() {
    setBusy(true);
    setMessage('');
    try {
      await loadCheckout();
      const order = await api.post(path + '/checkout');
      const gateway = new window.Razorpay({
        ...order.data, name: invoice.freelancer.name,
        modal: { ondismiss: () => setBusy(false) },
        handler: async response => {
          try { await api.post(path + '/confirm', response); window.location.reload(); }
          catch { setMessage('Confirmation pending. Check payment history before paying again.'); }
        },
      });
      gateway.open();
    } catch { setMessage('Unable to open checkout. Refresh the invoice and try again.'); setBusy(false); }
  }
  if (!balance || !['SENT', 'PARTIALLY_PAID'].includes(invoice.status)) return null;
  return <section className="card pay-panel">
    <div><h2>Pay {formatMoney(balance, invoice.currency)}</h2>
      {options.razorpay && <button disabled={busy} onClick={start}>Pay with Razorpay</button>}
      {options.upi && <p>Scan to pay {options.upi}. The freelancer confirms UPI transfers manually.</p>}
      {!options.upi && !options.razorpay && <p>Contact <a href={'mailto:' + invoice.freelancer.email}>{invoice.freelancer.email}</a> for payment instructions.</p>}
      <p role="status">{message}</p>
    </div>
    {options.qr && <img src={options.qr} alt="UPI payment QR code" width="150"/>}
  </section>;
}
