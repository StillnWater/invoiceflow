import { selectedCurrency } from './currency';
// Money is stored/transmitted in paise; format for display.
export const fromPaise = (paise) => {
  if (typeof paise !== 'number' || isNaN(paise)) return 0;
  return Number((paise / 100).toFixed(2));
};

// Line-item unit prices are stored in rupees; convert to paise for formatMoney.
export const toPaise = (amount) => {
  if (typeof amount !== 'number' || isNaN(amount)) return 0;
  return Math.round(amount * 100);
};

export const lineAmountPaise = (quantity, unitPrice) =>
  Math.round(quantity * toPaise(unitPrice));

export const formatMoney = (paise, currency = selectedCurrency()) => {
  return `${currency} ${fromPaise(paise).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const statusLabel = (status) => (status || '').replace(/_/g, ' ');
