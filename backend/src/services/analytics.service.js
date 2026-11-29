import { LedgerEntry } from '../models/ledger.model.js';
import { Invoice } from '../models/invoice.model.js';
import { Client } from '../models/client.model.js';

export const getAnalyticsSummary = async (freelancerId, { months = 6 } = {}) => {
  const now = new Date();
  const startDate = new Date(now.getFullYear(), now.getMonth() - months + 1, 1);

  // KPIs from ledger
  const ledgerQuery = { freelancer: freelancerId };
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

  totalInvoiced = chargeTotal - reversalDebit;
  totalCollected = paymentTotal - reversalCredit;

  // Overdue from invoices (only SENT/PARTIALLY_PAID with dueDate < now)
  const overdueInvoices = await Invoice.find({
    freelancer: freelancerId,
    status: { $in: ['SENT', 'PARTIALLY_PAID'] },
    dueDate: { $lt: now },
  });

  for (const inv of overdueInvoices) {
    const balance = await getInvoiceBalanceForAnalytics(inv._id);
    if (balance > 0) {
      overdueAmount += balance;
      overdueCount += 1;
    }
  }

  invoiceCount = await Invoice.countDocuments({ freelancer: freelancerId, status: { $ne: 'DRAFT' } });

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
      else if (e.type === 'REVERSAL' && e.direction === 'DEBIT') invoiced -= e.amount;
      else if (e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses) collected += e.amount;
      else if (e.type === 'REVERSAL' && e.direction === 'CREDIT') collected -= e.amount;
    }
    monthlyRevenue.push({ month: monthKey, invoiced, collected });
  }

  // Status breakdown
  const statusBreakdown = await Invoice.aggregate([
    { $match: { freelancer: freelancerId, status: { $ne: 'DRAFT' } } },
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
    else if (e.type === 'REVERSAL' && e.direction === 'DEBIT') { c.invoiced -= e.amount; c.outstanding -= e.amount; }
    else if (e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses) { c.outstanding -= e.amount; }
    else if (e.type === 'REVERSAL' && e.direction === 'CREDIT') { c.outstanding += e.amount; }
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

  // Overdue invoices detail
  const overdueDetail = overdueInvoices.map(inv => {
    const balance = getInvoiceBalanceForAnalytics(inv._id); // simplified - actual needs to query per invoice
    const daysOverdue = Math.floor((now - new Date(inv.dueDate)) / (1000 * 60 * 60 * 24));
    return {
      invoiceId: inv._id,
      number: inv.number,
      client: inv.client,
      dueDate: inv.dueDate.toISOString().split('T')[0],
      balance: 0, // will be filled below
      daysOverdue,
    };
  });

  // Fill balance for overdue invoices
  for (const od of overdueDetail) {
    const entries = ledgerEntries.filter(e => e.invoice.toString() === od.invoiceId.toString());
    let bal = 0;
    for (const e of entries) {
      if (e.type === 'CHARGE' && !e.reverses) bal += e.amount;
      else if (e.type === 'REVERSAL' && e.direction === 'DEBIT') bal -= e.amount;
      else if (e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses) bal -= e.amount;
      else if (e.type === 'REVERSAL' && e.direction === 'CREDIT') bal += e.amount;
    }
    od.balance = bal;
  }

  return {
    kpis: {
      totalInvoiced,
      totalCollected,
      outstanding: totalInvoiced - totalCollected,
      overdueAmount,
      overdueCount,
      invoiceCount,
    },
    monthlyRevenue,
    statusBreakdown,
    topClients,
    overdueInvoices: overdueDetail,
  };
};

async function getInvoiceBalanceForAnalytics(invoiceId) {
  const entries = await LedgerEntry.find({ invoice: invoiceId });
  return entries.reduce((bal, e) => {
    if (e.type === 'CHARGE' && !e.reverses) return bal + e.amount;
    if (e.type === 'REVERSAL' && e.direction === 'DEBIT') return bal - e.amount;
    if (e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses) return bal - e.amount;
    if (e.type === 'REVERSAL' && e.direction === 'CREDIT') return bal + e.amount;
    return bal;
  }, 0);
}