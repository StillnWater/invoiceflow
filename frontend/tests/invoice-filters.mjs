// Run npm run test:invoice-filters after installing Playwright Chromium.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { registerClientFilterTests } from './client-filter-cases.mjs';

const origin = 'https://invoiceflow.test';
const path = '/freelancer/invoices';
let browser;
before(async () => { browser = await chromium.launch(); });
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

function clientInvoice(page) {
  return {
    _id: `synthetic-${page}`, number: `TEST-${page}`, status: 'SENT',
    freelancer: { name: 'Synthetic freelancer' }, total: 10000, currency: 'INR',
    issueDate: '2026-01-01', dueDate: '2026-02-01', isOverdue: false,
  };
}

test('client pagination resets on filter changes and keeps keyboard focus on page changes', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(10000);
  const pageTwoRequested = Promise.withResolvers();
  const releasePageTwo = Promise.withResolvers();
  const overdueRequested = Promise.withResolvers();
  const releaseOverdue = Promise.withResolvers();
  const outstandingRequested = Promise.withResolvers();
  const releaseOutstanding = Promise.withResolvers();
  const requests = [];
  let holdPageTwo = true;
  let failPageTwo = true;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
    if (url.pathname === '/client') return route.fulfill({ path: 'dist/index.html' });
    if (/^\/assets\/[\w.-]+\.(css|js)$/.test(url.pathname)) return route.fulfill({ path: 'dist' + url.pathname });
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { role: 'CLIENT', name: 'Example' } } });
    if (url.pathname === '/api/workspace') return route.fulfill({ json: {
      business: {}, owner: { name: 'Example' }, teams: [], hidden: [], permissions: [],
    } });
    if (url.pathname === '/api/workspace/notifications') return route.fulfill({ json: [] });
    if (url.pathname !== '/api/invoices') return route.abort();
    const view = url.searchParams.get('view') || '';
    const number = Number(url.searchParams.get('page'));
    requests.push({ view, number });
    if (view === 'overdue') {
      overdueRequested.resolve();
      await releaseOverdue.promise;
      return route.fulfill({ json: { invoices: [], total: 0, pages: 0 } });
    }
    if (view === 'outstanding') {
      outstandingRequested.resolve();
      await releaseOutstanding.promise;
      return route.fulfill({ status: 500, json: { message: 'Synthetic invoice failure' } });
    }
    if (number === 2 && failPageTwo) {
      failPageTwo = false;
      return route.fulfill({ status: 500, json: { message: 'Synthetic page failure' } });
    }
    if (number === 2 && holdPageTwo) {
      holdPageTwo = false;
      pageTwoRequested.resolve();
      await releasePageTwo.promise;
    }
    return route.fulfill({ json: { invoices: [clientInvoice(number)], total: 201, pages: 3 } });
  });

  try {
    await page.goto(origin + '/client');
    const filter = page.getByLabel('Show invoices');
    const next = page.getByRole('button', { name: /Next/ });
    const nextIsFocused = () => next.evaluate(el => el === document.activeElement);
    await page.getByText('TEST-1', { exact: true }).waitFor();
    await page.getByText('Page 1 of 3', { exact: true }).waitFor();

    // A failed page request under the same filter keeps the last successful
    // pagination mounted, keeps focus on Next, and lets Prev go back.
    const prev = page.getByRole('button', { name: /Prev/ });
    await next.focus();
    await page.keyboard.press('Enter');
    await page.getByText('Synthetic page failure', { exact: true }).waitFor();
    assert.equal(await page.getByText('Page 2 of 3', { exact: true }).count(), 1);
    assert.equal(await prev.isEnabled(), true);
    assert.equal(await next.isEnabled(), true);
    assert.equal(await nextIsFocused(), true);
    await prev.click();
    await page.getByText('TEST-1', { exact: true }).waitFor();
    await page.getByText('Page 1 of 3', { exact: true }).waitFor();

    // Enter on the focused Next button must not drop keyboard focus to the
    // body while page 2 loads or after it arrives with Next still enabled.
    await next.focus();
    assert.equal(await nextIsFocused(), true);
    await page.keyboard.press('Enter');
    await pageTwoRequested.promise;
    await page.getByText('Loading invoices…', { exact: true }).waitFor();
    assert.equal(await page.getByText('Page 2 of 3', { exact: true }).count(), 1);
    assert.equal(await next.isEnabled(), true);
    assert.equal(await nextIsFocused(), true);
    releasePageTwo.resolve();
    await page.getByText('TEST-2', { exact: true }).waitFor();
    await page.getByText('Page 2 of 3', { exact: true }).waitFor();
    assert.equal(await next.isEnabled(), true);
    assert.equal(await nextIsFocused(), true);

    // Changing the filter from page 2 resets to page 1 and exposes no
    // pagination from the previous filter while loading or when empty.
    await filter.selectOption('overdue');
    await overdueRequested.promise;
    await page.getByText('Loading invoices…', { exact: true }).waitFor();
    assert.equal(await page.getByText(/Page \d+ of \d+/).count(), 0);
    assert.equal(await page.getByRole('button', { name: /Next/ }).count(), 0);
    releaseOverdue.resolve();
    await page.getByText('No invoices yet.', { exact: true }).waitFor();
    assert.equal(await page.getByText(/Page \d+ of \d+/).count(), 0);
    assert.deepEqual(requests.filter(r => r.view === 'overdue'), [{ view: 'overdue', number: 1 }]);

    // Normal pagination still works after returning to a multi-page result.
    await filter.selectOption('');
    await page.getByText('Page 1 of 3', { exact: true }).waitFor();
    await next.click();
    await page.getByText('TEST-2', { exact: true }).waitFor();
    await page.getByText('Page 2 of 3', { exact: true }).waitFor();

    // A failed filter request also exposes no stale pagination.
    await filter.selectOption('outstanding');
    await outstandingRequested.promise;
    assert.equal(await page.getByText(/Page \d+ of \d+/).count(), 0);
    assert.equal(await page.getByRole('button', { name: /Next/ }).count(), 0);
    releaseOutstanding.resolve();
    await page.getByText('Synthetic invoice failure', { exact: true }).waitFor();
    assert.equal(await page.getByText(/Page \d+ of \d+/).count(), 0);
    assert.equal(await page.getByRole('button', { name: /Next/ }).count(), 0);
    assert.deepEqual(requests.filter(r => r.view === 'outstanding'), [{ view: 'outstanding', number: 1 }]);
  } finally {
    releasePageTwo.resolve();
    releaseOverdue.resolve();
    releaseOutstanding.resolve();
  }
});

const reportsPath = '/freelancer/reports';

function reportResponse(period) {
  const totals = { revenue: 0, tax: 0, collected: 0, expenses: 0, profit: 0 };
  return {
    period, currency: 'INR', totals, categories: [], asOf: '2026-01-01',
    bands: [], ageing: [], forecast: [],
    rows: [{ month: period.length === 4 ? `${period}-01` : period, ...totals }],
  };
}

test('yearly selector recovers after clearing or directly switching from an out-of-range month', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(10000);
  const periods = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
    if (url.pathname === reportsPath) return route.fulfill({ path: 'dist/index.html' });
    if (/^\/assets\/[\w.-]+\.(css|js)$/.test(url.pathname)) return route.fulfill({ path: 'dist' + url.pathname });
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { role: 'FREELANCER', name: 'Example' } } });
    if (url.pathname === '/api/workspace') return route.fulfill({ json: {
      business: {}, owner: { name: 'Example' }, teams: [], hidden: [], permissions: [],
    } });
    if (url.pathname === '/api/workspace/notifications') return route.fulfill({ json: [] });
    if (url.pathname !== '/api/finance/reports') return route.abort();
    const period = url.searchParams.get('period');
    periods.push(period);
    // Mirror the real reports API: only 19xx/20xx periods are accepted,
    // so 2100-01 (and a bare 2100) fail with this 400 instead of data.
    if (!/^(19|20)\d{2}(-(0[1-9]|1[012]))?$/.test(period ?? '')) {
      return route.fulfill({ status: 400, json: { message: 'Choose a valid month or year' } });
    }
    return route.fulfill({ json: reportResponse(period) });
  });

  await page.goto(origin + reportsPath);
  const year = page.getByLabel('Report year');
  const exportButton = page.getByRole('button', { name: 'Export CSV' });
  await page.getByRole('heading', { name: /Profit and loss/ }).waitFor();
  const initialYear = await year.inputValue();
  assert.equal(periods.at(-1), initialYear);
  assert.equal(await exportButton.isEnabled(), true);

  // Valid year selection still works, and becomes the last valid period.
  await year.selectOption('2025');
  await page.getByRole('heading', { name: /Profit and loss · 2025/ }).waitFor();
  assert.equal(periods.at(-1), '2025');

  // Regression: an out-of-range typed month must not replace the cached
  // valid month. The API rejects 2100-01 with a 400; switching straight
  // to Yearly without clearing it must restore 2025 in both the dropdown
  // and the requested period, never show 2099 while requesting 2100.
  await page.getByRole('button', { name: 'Monthly' }).click();
  const monthInput = page.getByLabel('Report month');
  assert.match(await monthInput.inputValue(), /^2025-\d{2}$/);
  await monthInput.fill('2100-01');
  await page.getByText('Choose a valid month or year', { exact: true }).waitFor();
  assert.equal(periods.at(-1), '2100-01');
  await page.getByRole('button', { name: 'Yearly' }).click();
  await page.getByRole('heading', { name: /Profit and loss · 2025/ }).waitFor();
  assert.equal(await year.inputValue(), '2025');
  assert.equal(periods.at(-1), '2025');
  assert.equal(periods.includes('2100'), false);
  assert.equal(await page.getByText('Choose a valid month or year', { exact: true }).count(), 0);
  assert.equal(await exportButton.isEnabled(), true);

  // Same recovery via the clearing path: 2100-01, clear the month input,
  // then return to Yearly and land back on visible/requested 2025.
  await page.getByRole('button', { name: 'Monthly' }).click();
  assert.match(await monthInput.inputValue(), /^2025-\d{2}$/);
  await monthInput.fill('2100-01');
  await page.getByText('Choose a valid month or year', { exact: true }).waitFor();
  assert.equal(periods.at(-1), '2100-01');
  await monthInput.fill('');
  await page.getByText('Choose a reporting period.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Yearly' }).click();
  await page.getByRole('heading', { name: /Profit and loss · 2025/ }).waitFor();
  assert.equal(await year.inputValue(), '2025');
  assert.equal(periods.at(-1), '2025');
  assert.equal(periods.includes('2100'), false);

  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByRole('button', { name: 'Monthly' }).click();
    const month = page.getByLabel('Report month');
    assert.match(await month.inputValue(), /^2025-\d{2}$/);
    await month.fill('');
    await page.getByText('Choose a reporting period.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Yearly' }).click();
    await page.getByRole('heading', { name: /Profit and loss · 2025/ }).waitFor();
    assert.equal(await year.inputValue(), '2025');
    assert.equal(periods.at(-1), '2025');
    assert.equal(await exportButton.isEnabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Print / PDF' }).isEnabled(), true);
  }

  // Valid month selection still works after recovery.
  await page.getByRole('button', { name: 'Monthly' }).click();
  await page.getByLabel('Report month').fill('2025-06');
  await page.getByRole('heading', { name: /Profit and loss · 2025-06/ }).waitFor();
  assert.equal(periods.at(-1), '2025-06');
});

// The existing CI command runs both filter families with the same browser.
registerClientFilterTests(() => browser);
