import PDFDocument from 'pdfkit';
import { Client } from '../models/client.model.js';
import { Payment } from '../models/payment.model.js';
import { Invoice } from '../models/invoice.model.js';
import { LedgerEntry } from '../models/ledger.model.js';
import { formatCurrency } from '../utils/money.js';

export async function collections(req, res, next) {
  try {
    const scope = { freelancer: req.user._id };
    let client;
    if (req.params.id) {
      client = await Client.findOne({ ...scope, _id: req.params.id });
      if (!client) return res.status(404).json({ message: 'Client not found' });
      scope.client = client._id;
    }
    const invoices = await Invoice.find({ ...scope, currency: req.currency }).select('number client status dueDate total currency')
      .populate('client', 'name').sort({ createdAt: -1 }).lean();
    const [payments, entries] = await Promise.all([
      Payment.find({ recordedBy: req.user._id, invoice: { $in: invoices.map(i => i._id) } })
        .select('invoice amount paidOn status method reference').sort({ paidOn: -1 }).lean(),
      LedgerEntry.find({ ...scope, invoice: { $in: invoices.map(i => i._id) } }).select('invoice type amount direction createdAt').lean(),
    ]);
    const balances = new Map();
    let invoiced = 0, collected = 0;
    const months = {};
    for (const e of entries) {
      const amount = e.direction === 'DEBIT' ? e.amount : -e.amount;
      balances.set(String(e.invoice), (balances.get(String(e.invoice)) || 0) + amount);
      const month = e.createdAt.toISOString().slice(0, 7);
      months[month] ??= { invoiced: 0, collected: 0 };
      if (e.type === 'CHARGE' || (e.type === 'REVERSAL' && amount < 0)) {
        invoiced += amount;
        months[month].invoiced += amount;
      } else {
        collected -= amount;
        months[month].collected -= amount;
      }
    }
    res.json({ client, payments, invoices: invoices.map(i => ({ ...i, balance: balances.get(String(i._id)) || 0 })),
      invoiced, collected, outstanding: invoiced - collected, months });
  } catch (err) { next(err); }
}

export async function receipt(req, res, next) {
  try {
    const payment = await Payment.findOne({ _id: req.params.id, status: 'COMPLETED' });
    const invoice = payment && await Invoice.findById(payment.invoice)
      .populate('client', 'name user freelancer').populate('freelancer', 'name email');
    const allowed = invoice && invoice.status !== 'DRAFT' && (req.user.role === 'FREELANCER'
      ? invoice.freelancer._id.equals(req.user._id)
      : invoice.client?.user?.equals(req.user._id) && invoice.client.freelancer.equals(invoice.freelancer._id));
    if (!allowed) return res.status(404).json({ message: 'Receipt unavailable' });
    const doc = new PDFDocument({ size: 'A4', margin: 54 });
    res.type('application/pdf').attachment('Receipt-' + payment.id + '.pdf');
    doc.pipe(res);
    doc.fontSize(24).fillColor('#4f46e5').text('Payment receipt').moveDown();
    doc.fontSize(11).fillColor('#19243a').text('Receipt ' + payment.id)
      .text('Invoice ' + invoice.number).text('Paid on ' + payment.paidOn.toISOString().slice(0, 10)).moveDown()
      .text('Received from ' + invoice.client.name).text('Received by ' + invoice.freelancer.name)
      .text(invoice.freelancer.email).moveDown().text('Method: ' + payment.method.replaceAll('_', ' '));
    if (payment.reference) doc.text('Reference: ' + payment.reference);
    doc.moveDown().fontSize(18).text('Amount received: ' + formatCurrency(payment.amount, invoice.currency));
    doc.end();
  } catch (err) { next(err); }
}
