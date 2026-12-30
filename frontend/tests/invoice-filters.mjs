// Run npm run test:invoice-filters after installing Playwright Chromium.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { registerClientFilterTests } from './client-filter-cases.mjs';

const origin = 'https://invoiceflow.test';
const path = '/freelancer/invoices';
let browser;
before(async () => { browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}); });
after(async () => { await browser?.close(); });

function response(status, page = 1, total = 1, pages = 1) {
  return {
    invoices: [{
      _id: `${status}-${page}`, number: `TEST-${status}-${page}`, status,
      client: { name: 'Synthetic client' }, total: 10000, currency: 'INR',
      issueDate: '2026-01-01', dueDate: '2026-02-01',
    }], total, pages,
  };
}

test('only the current invoice filter and page control the list', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(10000);
  const draftRequested = Promise.withResolvers();
  const releaseDraft = Promise.withResolvers();
  const draftFinished = Promise.withResolvers();
  const voidRequested = Promise.withResolvers();
  const releaseVoid = Promise.withResolvers();
  const requests = [];
  // Intercept all network; use only the built frontend and synthetic fixtures.
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
    if (url.pathname === path) return route.fulfill({ path: 'dist/index.html' });
    if (/^\/assets\/[\w.-]+\.(css|js)$/.test(url.pathname)) return route.fulfill({ path: 'dist' + url.pathname });
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { role: 'FREELANCER', name: 'Example' } } });
    if (url.pathname === '/api/workspace') return route.fulfill({ json: {
      business: {}, owner: { name: 'Example' }, teams: [], hidden: [], permissions: [],
    } });
    if (url.pathname === '/api/workspace/notifications') return route.fulfill({ json: [] });
    if (url.pathname !== '/api/invoices') return route.abort();
    const status = url.searchParams.get('status') || 'ALL';
    const number = Number(url.searchParams.get('page'));
    requests.push({ status, number });
    if (status === 'DRAFT') {
      draftRequested.resolve();
      try {
        await releaseDraft.promise;
        await route.fulfill({ json: response('DRAFT', 1, 99, 10) });
      } catch (error) {
        if (!route.request().failure()) throw error;
      } finally {
        draftFinished.resolve();
      }
      return;
    }
    if (status === 'VOID') {
      voidRequested.resolve();
      await releaseVoid.promise;
      return route.fulfill({ status: 500, json: { message: 'Synthetic invoice failure' } });
    }
    return route.fulfill({ json: status === 'PAID' ? response(status, number, 11, 2) : response(status, number) });
  });

  try {
    await page.goto(origin + path);
    const filter = page.getByRole('combobox', { name: 'Show', exact: true });
    await page.getByText('TEST-ALL-1', { exact: true }).waitFor();
    await filter.selectOption('SENT');
    await page.getByText('TEST-SENT-1', { exact: true }).waitFor();
    const isDraft = request => new URL(request.url()).searchParams.get('status') === 'DRAFT';
    const draftSettled = Promise.race([
      page.waitForEvent('requestfinished', { predicate: isDraft }),
      page.waitForEvent('requestfailed', { predicate: isDraft }),
    ]);
    await filter.selectOption('DRAFT');
    await draftRequested.promise;
    await filter.selectOption('PAID');
    await page.getByText('TEST-PAID-1', { exact: true }).waitFor();
    releaseDraft.resolve();
    await draftFinished.promise;
    await draftSettled;
    // Flush rendering after the delayed response or its cancellation.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await filter.inputValue(), 'PAID');
    assert.equal(await page.getByText('TEST-DRAFT-1', { exact: true }).count(), 0);
    assert.equal(await page.getByText('TEST-PAID-1', { exact: true }).count(), 1);
    assert.equal(await page.getByRole('heading', { name: 'Invoices (11)' }).count(), 1);
    assert.equal(await page.getByText('Page 1 of 2', { exact: true }).count(), 1);

    const prev = page.getByRole('button', { name: /Prev/ });
    const next = page.getByRole('button', { name: /Next/ });
    assert.equal(await prev.isDisabled(), true);
    await next.click();
    await page.getByText('TEST-PAID-2', { exact: true }).waitFor();
    assert.equal(await next.isDisabled(), true);
    assert.equal(await prev.isEnabled(), true);

    await filter.selectOption('VOID');
    await voidRequested.promise;
    assert.equal(await page.getByText('TEST-PAID-2', { exact: true }).count(), 0);
    await page.getByText('Loading invoices…', { exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Invoices', exact: true }).count(), 1);
    assert.equal(await page.getByText(/Page \d+ of \d+/).count(), 0);
    releaseVoid.resolve();
    await page.getByText('Synthetic invoice failure', { exact: true }).waitFor();
    assert.equal(await page.getByText('TEST-PAID-2', { exact: true }).count(), 0);
    assert.equal(await page.locator('.empty').count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Invoices', exact: true }).count(), 1);
    await filter.selectOption('SENT');
    await page.getByText('TEST-SENT-1', { exact: true }).waitFor();
    assert.equal(await page.getByText('Synthetic invoice failure', { exact: true }).count(), 0);
    assert.deepEqual(requests.filter(r => r.status === 'VOID'), [{ status: 'VOID', number: 1 }]);
    assert.equal(requests.at(-1).number, 1);
  } finally {
    releaseDraft.resolve();
    releaseVoid.resolve();
  }
});

// The existing CI command runs both filter families with the same browser.
registerClientFilterTests(() => browser);
