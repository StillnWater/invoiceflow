import { Invoice } from '../models/invoice.model.js';
import { Payment } from '../models/payment.model.js';
import { LedgerEntry } from '../models/ledger.model.js';
import { Client } from '../models/client.model.js';
import { withLock } from '../utils/lock.js';
import { getInvoiceBalance, postPayment, postReversal } from '../services/ledger.service.js';

export const recordPayment = async (req, res, next) => {
  try {
    const { amount, method, reference, idempotencyKey, paidOn } = req.body;
    const invoiceId = req.invoiceId || req.params.id;
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return res.status(400).json({ message: 'Payment amount must be a positive integer in paise' });
    }
    if (!['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'OTHER'].includes(method)) {
      return res.status(400).json({ message: 'Valid payment method is required' });
    }
    if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim() || idempotencyKey.length > 128) {
      return res.status(400).json({ message: 'Valid idempotency key is required' });
    }
    if (paidOn !== undefined && (typeof paidOn !== 'string' || !Number.isFinite(new Date(paidOn).getTime()))) {
      return res.status(400).json({ message: 'Invalid payment date' });
    }

    await withLock('invoice-' + String(invoiceId).toLowerCase(), async () => {
      const invoice = await Invoice.findOne({ _id: invoiceId, freelancer: req.user._id });
      if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

      // Idempotency is only meaningful inside the authorized invoice and account.
      const existing = await Payment.findOne({ idempotencyKey });
      if (existing) {
        if (!existing.invoice.equals(invoice._id) || !existing.recordedBy.equals(req.user._id)) {
          return res.status(409).json({ message: 'Idempotency key already in use' });
        }
        return res.json({ message: 'Payment already recorded', payment: existing });
      }
      if (!['SENT', 'PARTIALLY_PAID'].includes(invoice.status)) {
        return res.status(400).json({ message: 'Cannot record payment on ' + invoice.status + ' invoice' });
      }

      const client = await Client.findOne({ _id: invoice.client, freelancer: req.user._id });
      if (!client) return res.status(404).json({ message: 'Client not found' });

      const remainingBalance = await getInvoiceBalance(invoice._id);
      if (amount > remainingBalance) {
        return res.status(400).json({ message: 'Payment amount exceeds remaining balance' });
      }

      let payment;
      try {
        payment = await Payment.create({
          invoice: invoice._id,
          recordedBy: req.user._id,
          amount, method, reference, paidOn: paidOn || new Date(), idempotencyKey,
        });
      } catch (error) {
        if (error.code === 11000) {
          const retry = await Payment.findOne({ idempotencyKey, invoice: invoice._id, recordedBy: req.user._id });
          if (retry) return res.json({ message: 'Payment already recorded', payment: retry });
          return res.status(409).json({ message: 'Idempotency key already in use' });
        }
        throw error;
      }
      await postPayment({
        freelancer: req.user._id,
        client: client._id,
        invoice: invoice._id,
        payment: payment._id,
        amount,
        memo: 'Payment of ' + amount + ' paise via ' + method,
      });
      const balance = await getInvoiceBalance(invoice._id);
      invoice.status = balance === 0 ? 'PAID' : 'PARTIALLY_PAID';
      await invoice.save();
      return res.json({ message: 'Payment recorded successfully', payment, remainingBalance: balance, invoiceStatus: invoice.status });
    });
  } catch (error) {
    next(error);
  }
};

export const getPayments = async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id);

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    if (req.user.role === 'FREELANCER') {
      if (invoice.freelancer.toString() !== req.user._id.toString()) {
        return res.status(403).json({ message: 'Access denied' });
      }
    } else if (req.user.role === 'CLIENT') {
      const clientRecord = await Client.findOne({ _id: invoice.client, user: req.user._id, freelancer: invoice.freelancer });
      if (!clientRecord || invoice.status === 'DRAFT') {
        return res.status(403).json({ message: 'Access denied' });
      }
    } else if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Access denied' });
    }

    const payments = await Payment.find({ invoice: invoice._id }).sort({ paidOn: -1 });
    res.json({ payments });
  } catch (error) {
    next(error);
  }
};

export const reversePayment = async (req, res, next) => {
  try {
    const candidate = await Payment.findOne({ _id: req.params.id, recordedBy: req.user._id });
    if (!candidate) return res.status(404).json({ message: 'Payment not found' });

    await withLock('invoice-' + candidate.invoice.toString(), async () => {
      const payment = await Payment.findOne({ _id: candidate._id, recordedBy: req.user._id, status: 'COMPLETED' });
      if (!payment) return res.status(404).json({ message: 'Payment not found' });
      const invoice = await Invoice.findOne({ _id: payment.invoice, freelancer: req.user._id });
      if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

      const entry = await LedgerEntry.findOne({ invoice: invoice._id, payment: payment._id, type: 'PAYMENT' });
      if (!entry) return res.status(409).json({ message: 'Payment has no ledger entry' });
      await postReversal({
        reverses: entry._id,
        freelancer: req.user._id,
        client: invoice.client,
        invoice: invoice._id,
        payment: payment._id,
        amount: payment.amount,
        memo: 'Payment reversal for ' + invoice.number,
      });
      payment.status = 'REVERSED';
      await payment.save();

      const balance = await getInvoiceBalance(invoice._id);
      invoice.status = balance === 0 ? 'PAID' : balance >= invoice.total ? 'SENT' : 'PARTIALLY_PAID';
      await invoice.save();
      res.json({ message: 'Payment reversed successfully', payment, remainingBalance: balance, invoiceStatus: invoice.status });
    });
  } catch (error) {
    next(error);
  }
};
