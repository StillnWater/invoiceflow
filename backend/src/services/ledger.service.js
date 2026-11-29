import { LedgerEntry } from '../models/ledger.model.js';
import { Invoice } from '../models/invoice.model.js';

export const postCharge = async ({ freelancer, client, invoice, amount, memo }) => {
  return LedgerEntry.create({
    freelancer,
    client,
    invoice,
    type: 'CHARGE',
    amount,
    direction: 'DEBIT',
    memo,
  });
};

export const postPayment = async ({ freelancer, client, invoice, payment, amount, memo }) => {
  return LedgerEntry.create({
    freelancer,
    client,
    invoice,
    payment,
    type: 'PAYMENT',
    amount,
    direction: 'CREDIT',
    memo,
  });
};

export const postReversal = async ({ reverses, freelancer, client, invoice, payment, amount, memo }) => {
  return LedgerEntry.create({
    freelancer,
    client,
    invoice,
    payment,
    type: 'REVERSAL',
    amount,
    direction: reverses.direction === 'DEBIT' ? 'CREDIT' : 'DEBIT',
    reverses,
    memo,
  });
};

export const getInvoiceBalance = async (invoiceId) => {
  const entries = await LedgerEntry.find({ invoice: invoiceId });
  return entries.reduce((balance, entry) => {
    return entry.direction === 'DEBIT' ? balance + entry.amount : balance - entry.amount;
  }, 0);
};

export const getClientStatement = async (clientFilter, { startDate, endDate, page = 1, limit = 20 }) => {
  const query = { client: clientFilter };

  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) query.createdAt.$gte = new Date(startDate);
    if (endDate) query.createdAt.$lte = new Date(endDate);
  }

  const [entries, total] = await Promise.all([
    LedgerEntry.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    LedgerEntry.countDocuments(query),
  ]);

  // Compute the balance accumulated by all entries OLDER than this page,
  // so the running balance is correct even when paginating newest-first.
  let startBalance = 0;
  if (entries.length > 0) {
    const oldest = entries[entries.length - 1];
    const olderEntries = await LedgerEntry.find({
      ...query,
      $or: [
        { createdAt: { $lt: oldest.createdAt } },
        { createdAt: oldest.createdAt, _id: { $lt: oldest._id } },
      ],
    });
    startBalance = olderEntries.reduce(
      (sum, e) => (e.direction === 'DEBIT' ? sum + e.amount : sum - e.amount),
      0
    );
  }

  // Walk the page chronologically (oldest first), then return newest-first.
  const chronological = [...entries].reverse();
  let balance = startBalance;
  const balances = new Map();
  for (const e of chronological) {
    balance += e.direction === 'DEBIT' ? e.amount : -e.amount;
    balances.set(String(e._id), balance);
  }

  const entriesWithBalance = entries.map(e => ({
    ...e.toObject(),
    runningBalance: balances.get(String(e._id)),
  }));

  return { entries: entriesWithBalance, total, closingBalance: balance };
};