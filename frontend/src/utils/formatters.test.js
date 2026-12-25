import { expect, it } from 'vitest';
import { formatMoney, lineAmountPaise, toPaise } from './formatters';

it('formats a fractional-quantity line item at full value', () => {
  expect(formatMoney(toPaise(199.99))).toBe('INR 199.99');
  expect(lineAmountPaise(2.5, 199.99)).toBe(49998);
  expect(formatMoney(lineAmountPaise(2.5, 199.99))).toBe('INR 499.98');
});
