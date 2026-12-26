import { LedgerEntry } from '../models/ledger.model.js';
import { Invoice } from '../models/invoice.model.js';
import { Client } from '../models/client.model.js';

export const getAnalyticsSummary = async (freelancerId, { months = 6, currency = 'INR' } = {}) => {
  const now = new Date();


  // KPIs from ledger
  const scope = { freelancer: freelancerId, currency };
  const ids = await Invoice.distinct('_id', scope);
  const ledgerQuery = { freelancer: freelancerId, invoice: { $in: ids } };
  const ledgerEntries = await LedgerEntry.find(ledgerQuery);

  let totalInvoiced = 0;
  let totalCollected = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  let invoiceCount = 0;

  const chargeTotal = ledgerEntries
    .filter(e => e.type === 'CHARGE' && !e.reverses)
    .reduce((sum, e) => sum + e.amount, 0);

  const paymentTotal = ledgerEntries
    .filter(e => e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses)
    .reduce((sum, e) => sum + e.amount, 0);

  const reversalDebit = ledgerEntries
    .filter(e => e.type === 'REVERSAL' && e.direction === 'DEBIT')
    .reduce((sum, e) => sum + e.amount, 0);

  const reversalCredit = ledgerEntries
    .filter(e => e.type === 'REVERSAL' && e.direction === 'CREDIT')
    .reduce((sum, e) => sum + e.amount, 0);

  totalInvoiced = chargeTotal - reversalCredit;
  totalCollected = paymentTotal - reversalDebit;

  const balances = new Map();
  for (const entry of ledgerEntries) {
    const key = String(entry.invoice);
    balances.set(key, (balances.get(key) || 0) + (entry.direction === 'DEBIT' ? entry.amount : -entry.amount));
  }

  const [open, recentInvoices, recentPayments] = await Promise.all([
    Invoice.find({ ...scope, status: { $in: ['SENT', 'PARTIALLY_PAID'] } })
      .select('number client dueDate').populate('client', 'name').sort({ dueDate: 1 }).lean(),
    Invoice.find(scope).sort({ createdAt: -1, _id: -1 }).limit(5)
      .select('number client status total createdAt').populate('client', 'name').lean(),
    LedgerEntry.find({ ...ledgerQuery, type: 'PAYMENT' }).sort({ createdAt: -1, _id: -1 })
      .select('amount invoice client createdAt payment').populate('client', 'name')
      .populate('invoice', 'number').populate('payment', 'status').limit(5).lean(),
  ]);
  const reminders = open.map(inv => ({
    invoiceId: inv._id, number: inv.number, client: inv.client?._id, name: inv.client?.name,
    dueDate: inv.dueDate.toISOString().slice(0, 10),
    balance: balances.get(String(inv._id)) || 0,
    daysOverdue: Math.floor((now - inv.dueDate) / 86400000),
  })).filter(item => item.balance > 0);
  const overdueDetail = reminders.filter(item => item.daysOverdue >= 0);
  const upcomingInvoices = reminders.filter(item => item.daysOverdue < 0);
  overdueAmount = overdueDetail.reduce((sum, item) => sum + item.balance, 0);
  overdueCount = overdueDetail.length;

  invoiceCount = await Invoice.countDocuments({ ...scope, status: { $ne: 'DRAFT' } });

  // Monthly revenue (last N months)
  const monthlyRevenue = [];
  for (let i = months - 1; i >= 0; i--) {
    const monthStart = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    const monthKey = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, '0')}`;

    const monthEntries = ledgerEntries.filter(e =>
      e.createdAt >= monthStart && e.createdAt < monthEnd
    );

    let invoiced = 0;
    let collected = 0;
    for (const e of monthEntries) {
      if (e.type === 'CHARGE' && !e.reverses) invoiced += e.amount;
      else if (e.type === 'REVERSAL' && e.direction === 'CREDIT') invoiced -= e.amount;
      else if (e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses) collected += e.amount;
      else if (e.type === 'REVERSAL' && e.direction === 'DEBIT') collected -= e.amount;
    }
    monthlyRevenue.push({ month: monthKey, invoiced, collected });
  }

  // Status breakdown
  const statusBreakdown = await Invoice.aggregate([
    { $match: { ...scope, status: { $ne: 'DRAFT' } } },
    { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$total' } } },
    { $project: { status: '$_id', count: 1, amount: 1, _id: 0 } },
  ]);

  // Top clients — computed from the ledger (source of truth), not stored invoice totals
  const clientAgg = new Map();
  for (const e of ledgerEntries) {
    const key = e.client.toString();
    if (!clientAgg.has(key)) {
      clientAgg.set(key, { clientId: e.client, invoiced: 0, outstanding: 0 });
    }
    const c = clientAgg.get(key);
    if (e.type === 'CHARGE' && !e.reverses) { c.invoiced += e.amount; c.outstanding += e.amount; }
    else if (e.type === 'REVERSAL' && e.direction === 'CREDIT') { c.invoiced -= e.amount; c.outstanding -= e.amount; }
    else if (e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses) { c.outstanding -= e.amount; }
    else if (e.type === 'REVERSAL' && e.direction === 'DEBIT') { c.outstanding += e.amount; }
  }

  const topClientEntries = [...clientAgg.values()]
    .sort((a, b) => b.invoiced - a.invoiced)
    .slice(0, 10);

  const topClients = await Promise.all(
    topClientEntries.map(async (tc) => {
      const client = await Client.findById(tc.clientId).select('name');
      return { clientId: tc.clientId, name: client?.name || 'Unknown', invoiced: tc.invoiced, outstanding: tc.outstanding };
    })
  );

  return {
    kpis: {
      totalInvoiced,
      totalCollected,
      outstanding: totalInvoiced - totalCollected,
      overdueAmount,
      overdueCount,
      invoiceCount,
    },
    recentPayments, recentInvoices, upcomingInvoices,
    monthlyRevenue,
    statusBreakdown,
    topClients,
    overdueInvoices: overdueDetail,
  };
};
