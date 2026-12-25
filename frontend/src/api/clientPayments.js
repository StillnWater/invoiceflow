import api from './client';

export async function loadClientPayments(signal) {
  const invoices = new Set();
  const payments = new Map();
  let total;
  for (let page = 1; ; page++) {
    const { data } = await api.get('/invoices', {
      params: { page, limit: 100, includePayments: true },
      signal,
    });
    // Offset pages can overlap if the invoice list changes during loading.
    // Never present a total from an incomplete set of invoices.
    if (page === 1) total = data.total;
    if (data.total !== total || !Number.isInteger(data.pages) ||
        (total > 0 && data.page !== page) || !Array.isArray(data.payments)) {
      throw new Error('Incomplete payment history');
    }
    for (const invoice of data.invoices) invoices.add(invoice._id);
    for (const payment of data.payments) {
      if (payment.status === 'COMPLETED') payments.set(payment._id, payment);
    }
    if (page >= data.pages) break;
  }
  if (invoices.size !== total) throw new Error('Incomplete invoice history');
  return [...payments.values()].sort((a, b) => new Date(b.paidOn) - new Date(a.paidOn));
}
