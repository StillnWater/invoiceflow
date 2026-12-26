import { Invoice } from '../models/invoice.model.js';
import { LedgerEntry } from '../models/ledger.model.js';
import { Expense } from '../models/expense.model.js';
import { validationError } from '../utils/validation.js';

const day = 86400000;
const iso = date => date.toISOString().slice(0, 10);
const blank = () => ({ revenue: 0, tax: 0, collected: 0, expenses: 0, profit: 0 });
const bands = ['Current', '1–30 days', '31–60 days', '61–90 days', '91+ days'];

export async function financialReport(scope, period, now = new Date()) {
  if (typeof period !== 'string' || !/^(19|20)\d{2}(-(0[1-9]|1[012]))?$/.test(period)) {
    throw validationError('Choose a valid month or year');
  }
  const start = new Date(period + (period.length === 4 ? '-01-01' : '-01'));
  const end = new Date(start);
  const count = period.length === 4 ? 12 : 1;
  end.setUTCMonth(start.getUTCMonth() + count);
  const today = Date.parse(iso(now));
  const invoices = await Invoice.find({ ...scope, status: { $ne: 'DRAFT' } })
    .select('client number taxAmount dueDate status').populate('client', 'name').lean();
  const lookup = new Map(invoices.map(i => [String(i._id), i]));
  const [ledger, expenses] = await Promise.all([
    LedgerEntry.find({ freelancer: scope.freelancer, invoice: { $in: invoices.map(i => i._id) } })
      .select('invoice createdAt amount type direction').lean(),
    Expense.find({ ...scope, $or: [{ date: { $gte: start, $lt: end } },
      { date: { $gte: new Date(today - 90 * day), $lt: new Date(today) } }] }).lean(),
  ]);
  const rows = Array.from({ length: count }, (_, i) => ({
    month: iso(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1))).slice(0, 7), ...blank(),
  }));
  const balances = new Map();
  for (const entry of ledger) {
    const key = String(entry.invoice);
    const delta = entry.direction === 'DEBIT' ? entry.amount : -entry.amount;
    balances.set(key, (balances.get(key) || 0) + delta);
    if (entry.createdAt < start || entry.createdAt >= end) continue;
    const row = rows[count === 1 ? 0 : entry.createdAt.getUTCMonth()];
    if (entry.type === 'CHARGE' || (entry.type === 'REVERSAL' && delta < 0)) {
      const tax = Math.sign(delta) * (lookup.get(key).taxAmount || 0);
      row.tax += tax;
      row.revenue += delta - tax;
    } else row.collected -= delta;
  }
  let recent = 0;
  const categories = new Map();
  for (const e of expenses) {
    if (e.date >= today - 90 * day && e.date < today) recent += e.amount;
    if (e.date < start || e.date >= end) continue;
    rows[count === 1 ? 0 : e.date.getUTCMonth()].expenses += e.amount;
    categories.set(e.category, (categories.get(e.category) || 0) + e.amount);
  }
  const totals = blank();
  for (const row of rows) {
    row.profit = row.revenue - row.expenses;
    for (const k of Object.keys(totals)) totals[k] += row[k];
  }

  // Age current receivables by UTC calendar day. Past due amounts are not assumed collectible.
  const clients = new Map();
  const forecast = [0, 1, 2].map(i => ({
    from: iso(new Date(today + i * 30 * day)), to: iso(new Date(today + (i * 30 + 29) * day)),
    incoming: 0, outgoing: Math.round(recent / 3),
  }));
  for (const invoice of invoices) {
    const balance = balances.get(String(invoice._id)) || 0;
    if (balance <= 0 || !['SENT', 'PARTIALLY_PAID'].includes(invoice.status)) continue;
    const age = (today - Date.parse(iso(invoice.dueDate))) / day;
    const id = String(invoice.client?._id);
    if (!clients.has(id)) clients.set(id, { id, name: invoice.client?.name || 'Unknown', amounts: bands.map(() => 0), total: 0 });
    const client = clients.get(id);
    client.amounts[age <= 0 ? 0 : Math.min(4, Math.ceil(age / 30))] += balance;
    client.total += balance;
    if (age <= 0 && age > -90) forecast[Math.floor(-age / 30)].incoming += balance;
  }
  return { period, currency: scope.currency, rows, totals, categories: [...categories], asOf: iso(now),
    bands, ageing: [...clients.values()].sort((a,b) => b.total - a.total), forecast };
}
