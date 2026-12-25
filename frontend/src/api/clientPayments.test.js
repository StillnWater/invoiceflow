import { beforeEach, expect, it, vi } from 'vitest';
import api from './client';
import { loadClientPayments } from './clientPayments';

vi.mock('./client', () => ({ default: { get: vi.fn() } }));
beforeEach(() => api.get.mockReset());

function response(page, total, count) {
  const invoices = Array.from({ length: count }, (_, i) => ({ _id: String((page - 1) * 100 + i) }));
  const payments = invoices.map(inv => ({
    _id: 'p' + inv._id, amount: 10000, status: 'COMPLETED', paidOn: '2026-01-01',
  }));
  return { data: { invoices, payments, page, total, pages: Math.ceil(total / 100) } };
}

it('collects every completed payment once and sorts later-page payments with the rest', async () => {
  const first = response(1, 101, 100);
  const last = response(2, 101, 1);
  last.data.payments[0].paidOn = '2026-01-02';
  last.data.payments.push(first.data.payments[0], { _id: 'r', status: 'REVERSED', amount: 5000 });
  api.get.mockResolvedValueOnce(first).mockResolvedValueOnce(last);

  const signal = new AbortController().signal;
  const payments = await loadClientPayments(signal);
  expect(payments).toHaveLength(101);
  expect(payments[0]._id).toBe('p100');
  expect(payments.reduce((sum, p) => sum + p.amount, 0)).toBe(1010000);
  expect(api.get).toHaveBeenCalledTimes(2);
  for (const page of [1, 2]) {
    expect(api.get).toHaveBeenNthCalledWith(page, '/invoices', {
      params: { page, limit: 100, includePayments: true }, signal,
    });
  }
});

it.each([0, 1, 100])('stops on the first page for %i invoices', async count => {
  api.get.mockResolvedValueOnce(response(1, count, count));
  expect(await loadClientPayments()).toHaveLength(count);
  expect(api.get).toHaveBeenCalledTimes(1);
});

it('rejects rather than returning a partial history if the second request fails', async () => {
  api.get.mockResolvedValueOnce(response(1, 101, 100)).mockRejectedValueOnce(new Error('Page two failed'));
  await expect(loadClientPayments()).rejects.toThrow('Page two failed');
});

it('rejects overlapping invoice pages that would miss an invoice', async () => {
  const first = response(1, 101, 100);
  const last = response(2, 101, 1);
  last.data.invoices[0] = first.data.invoices[0];
  api.get.mockResolvedValueOnce(first).mockResolvedValueOnce(last);
  await expect(loadClientPayments()).rejects.toThrow('Incomplete invoice history');
});
