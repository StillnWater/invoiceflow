import { Invoice } from '../models/invoice.model.js';
import { getInvoiceBalance } from './ledger.service.js';
import { sendEmail } from './email.service.js';
import { formatCurrency } from '../utils/money.js';
import { withLock } from '../utils/lock.js';

export const mailReady = () => Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);
const open = { $in: ['SENT', 'PARTIALLY_PAID'] };

export async function toggleReminders(req, res, next) {
  try {
    const { enabled } = req.body;
    if (typeof enabled !== 'boolean') return res.status(400).json({ message: 'Specify enabled' });
    if (enabled && !mailReady()) return res.status(503).json({ message: 'Email is not configured' });
    const invoice = await Invoice.findOneAndUpdate(
      { _id: req.params.id, freelancer: req.user._id, status: open },
      { $set: { reminders: enabled } }, { returnDocument: 'after' }
    );
    if (!invoice) return res.status(404).json({ message: 'Open invoice not found' });
    res.json({ enabled: invoice.reminders });
  } catch (err) { next(err); }
}

export async function runReminders(now = new Date(), deliver = sendEmail) {
  if (!mailReady()) return;
  const day = 86400000;
  const today = Date.parse(now.toISOString().slice(0, 10));
  const filter = { reminders: true, status: open, dueDate: { $lt: new Date(today + 4 * day) } };
  for await (const row of Invoice.find(filter).select('_id').cursor()) {
    await withLock('invoice-' + row.id, async () => {
      const invoice = await Invoice.findOne({ ...filter, _id: row._id })
        .populate('client', 'email name archived').populate('freelancer', 'name status');
      if (!invoice?.client || invoice.client.archived || invoice.freelancer?.status !== 'ACTIVE') return;
      const due = invoice.dueDate.toISOString().slice(0, 10);
      const days = (today - Date.parse(due)) / day;
      const stage = days >= 7 ? 7 : days >= 1 ? 1 : days >= 0 ? 0 : -3;
      const start = Date.parse(due) + stage * day;
      if (invoice.reminderDates.some(d => +d >= start)) return;
      const balance = await getInvoiceBalance(row._id);
      if (balance <= 0) return;
      const claim = await Invoice.updateOne({ ...filter, _id: row._id,
        $or: [{ reminderClaim: null }, { reminderClaim: { $lt: new Date(+now - 3600000) } }],
        reminderDates: { $not: { $gte: new Date(start) } },
      }, { $set: { reminderClaim: now } });
      if (!claim.modifiedCount) return;
      const result = await deliver({
        to: invoice.client.email,
        subject: 'Payment reminder for ' + invoice.number,
        text: 'Hello ' + invoice.client.name + ',\n\n' + invoice.freelancer.name + ' has an outstanding balance of ' +
          formatCurrency(balance, invoice.currency) + ' on invoice ' + invoice.number + ' (due ' + due +
          '). Please check your invoice for payment instructions. If you have already paid, please disregard this email.',
      });
      if (result.sent) await Invoice.updateOne({ _id: row._id }, { $push: { reminderDates: now } });
    });
  }
}
