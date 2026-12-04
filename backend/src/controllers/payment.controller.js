import { Invoice } from '../models/invoice.model.js';
import { Payment } from '../models/payment.model.js';
import { LedgerEntry } from '../models/ledger.model.js';
import { Client } from '../models/client.model.js';
import { withLock } from '../utils/lock.js';
import { getInvoiceBalance } from '../services/ledger.service.js';

export const recordPayment = async (req, res, next) => {
  try {
    const { amount, method, reference, idempotencyKey, paidOn } = req.body;
    const invoiceId = req.invoiceId || req.params.id;

    if (!amount || amount <= 0) {
      return res.status(400).json({ message: 'Valid amount is required' });
    }

    if (!method) {
      return res.status(400).json({ message: 'Payment method is required' });
    }

    if (!idempotencyKey) {
      return res.status(400).json({ message: 'Idempotency key is required' });
    }

    const invoice = await Invoice.findOne({
      _id: invoiceId,
      freelancer: req.user._id,
    });

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    // Idempotency check first: a retry of an already-processed payment must
    // return the original result even if the invoice is now PAID.
    const existingPayment = await Payment.findOne({ idempotencyKey });
    if (existingPayment) {
      return res.status(200).json({
        message: 'Payment already recorded',
        payment: existingPayment,
      });
    }

    if (!['SENT', 'PARTIALLY_PAID'].includes(invoice.status)) {
      return res.status(400).json({ message: `Cannot record payment on ${invoice.status} invoice` });
    }

    // Get client for the payment entry
    const client = await Client.findById(invoice.client);
    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    // Use lock to handle concurrent payments
    let result;
    await withLock(`invoice-${invoiceId}`, async () => {
      // Calculate remaining balance from ledger
      const ledgerEntries = await LedgerEntry.find({
        invoice: invoice._id,
        type: 'CHARGE',
        $or: [{ reverses: null }, { reverses: { $exists: false } }]
      });

      const chargeTotal = ledgerEntries.reduce((sum, e) => sum + e.amount, 0);

      const paymentCredits = await LedgerEntry.find({
        invoice: invoice._id,
        type: 'PAYMENT',
        direction: 'CREDIT',
        $or: [{ reverses: null }, { reverses: { $exists: false } }]
      });

      const paymentTotal = paymentCredits.reduce((sum, e) => sum + e.amount, 0);
      const remainingBalance = chargeTotal - paymentTotal;

      if (amount > remainingBalance) {
        result = { error: 'OVERPAYMENT', message: 'Payment amount exceeds remaining balance' };
        return;
      }

      // Create payment
      const payment = new Payment({
        invoice: invoice._id,
        recordedBy: req.user._id,
        amount,
        method,
        reference,
        paidOn: paidOn || new Date(),
        idempotencyKey,
      });
      await payment.save();

      // Create ledger entry for payment
      await LedgerEntry.create({
        freelancer: req.user._id,
        client: client._id,
        invoice: invoice._id,
        payment: payment._id,
        type: 'PAYMENT',
        amount,
        direction: 'CREDIT',
        memo: `Payment of ${amount} paise via ${method}`,
      });

      // Update invoice status
      const newBalance = remainingBalance - amount;
      if (newBalance === 0) {
        invoice.status = 'PAID';
      } else {
        invoice.status = 'PARTIALLY_PAID';
      }
      await invoice.save();

      result = { payment, newBalance, status: invoice.status };
    });

    if (result?.error === 'OVERPAYMENT') {
      return res.status(400).json({ message: result.message });
    }

    res.json({
      message: 'Payment recorded successfully',
      payment: result.payment,
      remainingBalance: result.newBalance,
      invoiceStatus: result.status,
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
      const clientRecord = await Client.findOne({ _id: invoice.client, user: req.user._id });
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
    const payment = await Payment.findOne({
      _id: req.params.id,
      recordedBy: req.user._id,
      status: 'COMPLETED',
    });

    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    const invoice = await Invoice.findById(payment.invoice);
    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    // Mark payment as reversed
    payment.status = 'REVERSED';
    await payment.save();

    // Update invoice status
    const balance = getInvoiceBalance(invoice._id);
    if (balance > 0) {
      invoice.status = 'PARTIALLY_PAID';
    } else {
      invoice.status = 'PAID';
    }
    await invoice.save();

    res.json({ message: 'Payment reversed successfully', payment });
  } catch (error) {
    next(error);
  }
};