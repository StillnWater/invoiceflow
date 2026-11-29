export const toPaise = (amount) => {
  if (typeof amount !== 'number' || isNaN(amount)) return 0;
  return Math.round(amount * 100);
};

export const fromPaise = (paise) => {
  if (typeof paise !== 'number' || isNaN(paise)) return 0;
  return Number((paise / 100).toFixed(2));
};

export const formatCurrency = (paise, currency = 'INR') => {
  const amount = fromPaise(paise);
  return `${currency} ${amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
};