import { sendPaymentReceiptEmail } from './email.service.js';
import { Invoice } from '../models/invoice.model.js';
import { Payment } from '../models/payment.model.js';
import { Client } from '../models/client.model.js';
import { withLock } from '../utils/lock.js';
import { getInvoiceBalance, postPayment } from '../services/ledger.service.js';

export async function applyPayment({ freelancer, invoiceId, amount, method, reference, paidOn, idempotencyKey }) {
  return withLock('invoice-' + String(invoiceId).toLowerCase(), async () => {
    const invoice = await Invoice.findOne({ _id: invoiceId, freelancer: freelancer });
    if (!invoice) throw Object.assign(new Error('Invoice not found'), { status: 404 });

    // Idempotency is only meaningful inside the authorized invoice and account.
    const existing = await Payment.findOne({ idempotencyKey });
    if (existing) {
      if (!existing.invoice.equals(invoice._id) || !existing.recordedBy.equals(freelancer)) {
        throw Object.assign(new Error('Idempotency key already in use'), { status: 409 });
      }
      return ({ message: 'Payment already recorded', payment: existing });
    }
    if (!['SENT', 'PARTIALLY_PAID'].includes(invoice.status)) {
      throw Object.assign(new Error('Cannot record payment on ' + invoice.status + ' invoice'), { status: 400 });
    }

    const client = await Client.findOne({ _id: invoice.client, freelancer: freelancer });
    if (!client) throw Object.assign(new Error('Client not found'), { status: 404 });

    const remainingBalance = await getInvoiceBalance(invoice._id);
    if (amount > remainingBalance) {
      throw Object.assign(new Error('Payment amount exceeds remaining balance'), { status: 400 });
    }

    let payment;
    try {
      payment = await Payment.create({
        invoice: invoice._id,
        recordedBy: freelancer,
        amount, method, reference, paidOn: paidOn || new Date(), idempotencyKey,
      });
    } catch (error) {
      if (error.code === 11000) {
        const retry = await Payment.findOne({ idempotencyKey, invoice: invoice._id, recordedBy: freelancer });
        if (retry) return ({ message: 'Payment already recorded', payment: retry });
        throw Object.assign(new Error('Idempotency key already in use'), { status: 409 });
      }
      throw error;
    }
    await postPayment({
      freelancer: freelancer,
      client: client._id,
      invoice: invoice._id,
      payment: payment._id,
      amount,
      memo: 'Payment of ' + amount + ' paise via ' + method,
    });
    const balance = await getInvoiceBalance(invoice._id);
    invoice.status = balance === 0 ? 'PAID' : 'PARTIALLY_PAID';
    await invoice.save();

    // Only new payments reach this point. SMTP must not hold the invoice lock.
    if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
      void sendPaymentReceiptEmail(payment, invoice, client, balance)
        .catch(() => console.error('[email] Could not prepare payment receipt'));
    }
    return ({ message: 'Payment recorded successfully', payment, remainingBalance: balance, invoiceStatus: invoice.status });
  });
}
