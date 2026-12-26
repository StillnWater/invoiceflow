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
  const original = await LedgerEntry.findOne({ _id: reverses, freelancer, client, invoice });
  if (!original || original.type === 'REVERSAL' || original.amount !== amount) {
    throw new Error('Invalid ledger entry to reverse');
  }
  const existing = await LedgerEntry.findOne({ type: 'REVERSAL', reverses: original._id });
  if (existing) return existing;
  return LedgerEntry.create({
    freelancer,
    client,
    invoice,
    payment: payment || original.payment,
    type: 'REVERSAL',
    amount: original.amount,
    direction: original.direction === 'DEBIT' ? 'CREDIT' : 'DEBIT',
    reverses: original._id,
    memo,
  });
};

export const getInvoiceBalance = async (invoiceId) => {
  const entries = await LedgerEntry.find({ invoice: invoiceId });
  return entries.reduce((balance, entry) => {
    return entry.direction === 'DEBIT' ? balance + entry.amount : balance - entry.amount;
  }, 0);
};

export const getClientStatement = async (clientFilter, { startDate, endDate, page = 1, limit = 20, currency = 'INR', freelancer }) => {
  const query = { client: clientFilter, ...(freelancer ? { freelancer } : {}) };

  const ids = await Invoice.distinct('_id', { ...query, currency });
  if (currency === 'INR') ids.push(null); // Legacy standalone entries are in paise.
  query.invoice = { $in: ids };

  if (startDate !== undefined || endDate !== undefined) {
    query.createdAt = {};
    const isDateOnly = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    const isZonedTimestamp = (value) =>
      typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value);
    const parseDateFilter = (value) => {
      if (value === undefined) return null;
      if (!isDateOnly(value) && !isZonedTimestamp(value)) return new Date(NaN);
      const parsed = new Date(value);
      const calendarDate = value.slice(0, 10);
      const calendarCheck = new Date(`${calendarDate}T00:00:00.000Z`);
      if (
        Number.isNaN(parsed.getTime()) ||
        Number.isNaN(calendarCheck.getTime()) ||
        calendarCheck.toISOString().slice(0, 10) !== calendarDate
      ) return new Date(NaN);
      return parsed;
    };
    const parsedStartDate = parseDateFilter(startDate);
    const parsedEndDate = parseDateFilter(endDate);

    if (
      (parsedStartDate && Number.isNaN(parsedStartDate.getTime())) ||
      (parsedEndDate && Number.isNaN(parsedEndDate.getTime()))
    ) {
      const error = new Error('Invalid date range');
      error.status = 400;
      throw error;
    }

    let exclusiveEndDate = null;
    if (parsedEndDate && isDateOnly(endDate)) {
      // Date-only filters are interpreted in UTC; include the full end day.
      exclusiveEndDate = new Date(parsedEndDate);
      exclusiveEndDate.setUTCDate(exclusiveEndDate.getUTCDate() + 1);
    }

    if (
      parsedStartDate &&
      parsedEndDate &&
      parsedStartDate >= (exclusiveEndDate || new Date(parsedEndDate.getTime() + 1))
    ) {
      const error = new Error('Invalid date range');
      error.status = 400;
      throw error;
    }

    if (parsedStartDate) query.createdAt.$gte = parsedStartDate;
    if (exclusiveEndDate) query.createdAt.$lt = exclusiveEndDate;
    else if (parsedEndDate) query.createdAt.$lte = parsedEndDate;
  }

  // Count and balance the same filtered period, independently of the requested page.
  const [entries, totals] = await Promise.all([
    LedgerEntry.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    LedgerEntry.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          balance: {
            $sum: {
              $cond: [
                { $eq: ['$direction', 'DEBIT'] },
                '$amount',
                { $multiply: ['$amount', -1] },
              ],
            },
          },
        },
      },
    ]),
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

  const { total = 0, balance: closingBalance = 0 } = totals[0] ?? {};
  return {
    entries: entriesWithBalance,
    total,
    pages: Math.ceil(total / limit),
    closingBalance,
  };
};
