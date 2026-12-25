import { Invoice } from '../models/invoice.model.js';
import { Client } from '../models/client.model.js';
import { Payment } from '../models/payment.model.js';
import { LedgerEntry } from '../models/ledger.model.js';
import { createDraftInvoice, calculateTotals } from '../services/invoice.service.js';
import { postCharge, postPayment, postReversal, getInvoiceBalance } from '../services/ledger.service.js';
import { generateInvoicePdf } from '../services/pdf.service.js';
import { sendInvoiceEmail } from '../services/email.service.js';
import { withLock } from '../utils/lock.js';
import { parsePagination, validateInvoiceValues } from '../utils/validation.js';

export const createInvoice = async (req, res, next) => {
  try {
    const invoice = await createDraftInvoice(req.user._id, req.body);
    res.status(201).json({ message: 'Draft invoice created successfully', invoice });
  } catch (error) {
    if (error.message === 'Client not found' || error.message.includes('at least one item')) {
      return res.status(400).json({ message: error.message });
    }
    next(error);
  }
};

const VALID_STATUSES = ['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'VOID'];

export const getInvoices = async (req, res, next) => {
  try {
    const { status, client } = req.query;
    const includePayments = req.user.role === 'CLIENT' && req.query.includePayments === 'true';
    const { page, limit } = parsePagination(req.query, 10);
    const query = {};

    if (req.user.role === 'FREELANCER') {
      query.freelancer = req.user._id;
    } else if (req.user.role === 'CLIENT') {
      const clientRecords = await Client.find({ user: req.user._id }).select('_id freelancer');
      if (clientRecords.length === 0) {
        return res.json({ invoices: [], total: 0, pages: 0, ...(includePayments && { payments: [] }) });
      }
      query.$or = clientRecords.map(record => ({ client: record._id, freelancer: record.freelancer }));
      query.status = { $ne: 'DRAFT' };
    } else if (req.user.role === 'ADMIN') {
      // Admin sees all
    }

    // Whitelist scalar filters, and intersect them with the authorization
    // scope above rather than replacing its constraints.
    const filters = [];
    if (status) {
      if (typeof status !== 'string' || !VALID_STATUSES.includes(status)) {
        return res.status(400).json({ message: 'Invalid status filter' });
      }
      filters.push({ status });
    }
    if (client) {
      if (typeof client !== 'string' || !/^[a-f\d]{24}$/i.test(client)) {
        return res.status(400).json({ message: 'Invalid client filter' });
      }
      filters.push({ client });
    }
    if (filters.length) query.$and = filters;

    const skip = (Number(page) - 1) * Number(limit);
    const [invoices, total] = await Promise.all([
      Invoice.find(query)
        .populate('client', 'name email company')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(Number(limit)),
      Invoice.countDocuments(query),
    ]);

    const today = new Date();
    const formattedInvoices = invoices.map(inv => {
      const obj = inv.toObject();
      const isOverdue = ['SENT', 'PARTIALLY_PAID'].includes(obj.status) && new Date(obj.dueDate) < today;
      return { ...obj, isOverdue };
    });

    const result = {
      invoices: formattedInvoices,
      total,
      page: Number(page),
      pages: Math.ceil(total / Number(limit)),
    };
    if (includePayments) {
      // Batch only the invoices authorized above. One request per invoice can
      // exhaust the rate limit before a client finishes loading one page.
      result.payments = await Payment.find({
        invoice: { $in: invoices.map(inv => inv._id) },
        status: 'COMPLETED',
      }).select('invoice amount method paidOn status').lean();
    }
    res.json(result);
  } catch (error) {
    next(error);
  }
};

export const getInvoiceById = async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id)
      .populate('client', 'name email company address phone')
      .populate('freelancer', 'name email');

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    if (req.user.role === 'FREELANCER' && invoice.freelancer._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Access denied' });
    }
    if (req.user.role === 'CLIENT') {
      const clientRecord = await Client.findOne({ user: req.user._id, _id: invoice.client?._id, freelancer: invoice.freelancer?._id });
      if (!clientRecord || invoice.status === 'DRAFT') {
        return res.status(403).json({ message: 'Access denied' });
      }
    }

    const today = new Date();
    const isOverdue = ['SENT', 'PARTIALLY_PAID'].includes(invoice.status) && new Date(invoice.dueDate) < today;

    // Get payments and ledger entries for the invoice
    const payments = await Payment.find({ invoice: invoice._id });
    const ledger = await LedgerEntry.find({ invoice: invoice._id }).sort({ createdAt: 1 });

    res.json({ invoice: { ...invoice.toObject(), isOverdue }, payments, ledgerEntries: ledger });
  } catch (error) {
    next(error);
  }
};

export const updateInvoice = async (req, res, next) => {
  try {
    await withLock('invoice-' + req.params.id.toLowerCase(), async () => {
      const invoice = await Invoice.findOne({ _id: req.params.id, freelancer: req.user._id });

      if (!invoice) {
        return res.status(404).json({ message: 'Invoice not found' });
      }

      if (invoice.status !== 'DRAFT') {
        return res.status(409).json({ message: 'Only draft invoices can be edited' });
      }

      const { clientId, items = invoice.items, taxRate = invoice.taxRate, dueDate = invoice.dueDate, notes, currency } = req.body;
      if (clientId !== undefined) {
        if (typeof clientId !== 'string' || !/^[a-f\d]{24}$/i.test(clientId)) {
          return res.status(400).json({ message: 'Invalid client ID' });
        }
        const client = await Client.findOne({ _id: clientId, freelancer: req.user._id });
        if (!client) return res.status(404).json({ message: 'Client not found' });
        invoice.client = client._id;
      }
      validateInvoiceValues({ items, taxRate, dueDate });
      const { subtotal, taxAmount, total } = calculateTotals(items, taxRate);
      invoice.items = items;
      invoice.subtotal = subtotal;
      invoice.taxRate = taxRate;
      invoice.taxAmount = taxAmount;
      invoice.total = total;
      invoice.dueDate = dueDate;
      if (notes !== undefined) invoice.notes = notes;
      if (currency) invoice.currency = currency;

      await invoice.save();
      res.json({ message: 'Invoice updated successfully', invoice });
    });
  } catch (error) {
    next(error);
  }
};

export const deleteInvoice = async (req, res, next) => {
  try {
    await withLock('invoice-' + req.params.id.toLowerCase(), async () => {
      const invoice = await Invoice.findOne({ _id: req.params.id, freelancer: req.user._id });

      if (!invoice) {
        return res.status(404).json({ message: 'Invoice not found' });
      }

      if (invoice.status !== 'DRAFT') {
        return res.status(409).json({ message: 'Only draft invoices can be deleted' });
      }

      await invoice.deleteOne();
      res.json({ message: 'Invoice deleted successfully' });
    });
  } catch (error) {
    next(error);
  }
};

export const sendInvoice = async (req, res, next) => {
  try {
    await withLock('invoice-' + req.params.id.toLowerCase(), async () => {
      const invoice = await Invoice.findOne({ _id: req.params.id, freelancer: req.user._id });

      if (!invoice) {
        return res.status(404).json({ message: 'Invoice not found' });
      }

      if (invoice.status !== 'DRAFT') {
        return res.status(409).json({ message: `Invoice is in ${invoice.status} status, cannot send again` });
      }

      if (invoice.total <= 0) {
        return res.status(400).json({ message: 'Total must be greater than 0 to send' });
      }

      // Get client for the charge entry
      const client = await Client.findOne({ _id: invoice.client, freelancer: req.user._id });
      if (!client) {
        return res.status(404).json({ message: 'Client not found' });
      }

      // Update invoice status
      invoice.status = 'SENT';
      invoice.sentAt = new Date();
      await invoice.save();

      // Create ledger entry for the charge
      await postCharge({
        freelancer: req.user._id,
        client: client._id,
        invoice: invoice._id,
        amount: invoice.total,
        memo: `Charge for ${invoice.number}`,
      });

      // Fire-and-forget email
      sendInvoiceEmail(invoice, client, req.user).catch(() => {});

      res.json({
        message: 'Invoice sent successfully',
        invoice,
        balance: await getInvoiceBalance(invoice._id),
      });
    });
  } catch (error) {
    next(error);
  }
};

export const voidInvoice = async (req, res, next) => {
  try {
    await withLock('invoice-' + req.params.id.toLowerCase(), async () => {
      const invoice = await Invoice.findOne({ _id: req.params.id, freelancer: req.user._id })
        .populate('client');

      if (!invoice) {
        return res.status(404).json({ message: 'Invoice not found' });
      }

      if (invoice.status === 'DRAFT' || invoice.status === 'VOID') {
        return res.status(400).json({ message: 'Only sent invoices can be voided' });
      }

      // Check if there are completed payments
      const completedPayments = await Payment.countDocuments({
        invoice: invoice._id,
        status: 'COMPLETED',
      });

      if (completedPayments > 0) {
        return res.status(400).json({ message: 'Cannot void invoice with completed payments. Refund flow is out of scope.' });
      }

      // Get existing ledger entries to reverse them
      let chargeEntry = null;
      let paymentEntries = [];

      const reversesFilter = { $or: [{ reverses: null }, { reverses: { $exists: false } }] };

      if (invoice.status === 'SENT') {
        chargeEntry = await LedgerEntry.findOne({ invoice: invoice._id, type: 'CHARGE', ...reversesFilter });
      } else if (invoice.status === 'PARTIALLY_PAID' || invoice.status === 'PAID') {
        chargeEntry = await LedgerEntry.findOne({ invoice: invoice._id, type: 'CHARGE', ...reversesFilter });
        paymentEntries = await LedgerEntry.find({ invoice: invoice._id, type: 'PAYMENT', ...reversesFilter });
      }

      // Update invoice status
      invoice.status = 'VOID';
      invoice.voidedAt = new Date();
      await invoice.save();

      // Create reversals
      if (chargeEntry) {
        await postReversal({
          reverses: chargeEntry._id,
          freelancer: req.user._id,
          client: invoice.client._id,
          invoice: invoice._id,
          amount: chargeEntry.amount,
          memo: `Reversal of charge ${invoice.number}`,
        });
      }

      for (const paymentEntry of paymentEntries) {
        await postReversal({
          reverses: paymentEntry._id,
          freelancer: req.user._id,
          client: invoice.client._id,
          invoice: invoice._id,
          payment: paymentEntry.payment,
          amount: paymentEntry.amount,
          memo: `Reversal of payment for ${invoice.number}`,
        });
      }

      res.json({ message: 'Invoice voided successfully', invoice });
    });
  } catch (error) {
    next(error);
  }
};