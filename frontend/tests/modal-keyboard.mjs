// Run "npx playwright install chromium --only-shell" once, then "npm run test:modal".
// To check another installed engine, set MODAL_BROWSER to firefox or webkit.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, firefox, webkit } from 'playwright';

const client = { _id: 'sample', name: 'Example', email: 'client@example.test' };
const responses = {
  '/api/workspace': { business: {}, owner: { name: 'Example' }, teams: [], hidden: [], permissions: [] },
  '/api/workspace/notifications': [],
  '/api/auth/me': { user: { role: 'FREELANCER', name: 'Example' } },
  '/api/analytics/summary': {
    kpis: { totalInvoiced: 10000, totalCollected: 0, outstanding: 10000, overdueAmount: 10000, overdueCount: 1 },
    monthlyRevenue: Array.from({ length: 24 }, (_, i) => ({
      month: new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 7), invoiced: 10000, collected: 0,
    })),
    statusBreakdown: [{ status: 'SENT', count: 1, amount: 10000 }],
    recentInvoices: [], recentPayments: [], topClients: [], overdueInvoices: [], upcomingInvoices: [],
  },
  '/api/finance/expenses': [],
  '/api/invoices': { invoices: [{ _id: 'sample', client, number: 'TEST', total: 10000, status: 'SENT' }], total: 1, pages: 1 },
  '/api/clients': { clients: [client] },
  '/api/invoices/sample': {
    invoice: { _id: 'sample', number: 'TEST', status: 'SENT', total: 10000, items: [], client },
    ledgerEntries: [{ _id: 'charge', type: 'CHARGE', direction: 'DEBIT', amount: 10000 }],
    payments: [],
  },
};

const engine = { chromium, firefox, webkit }[process.env.MODAL_BROWSER || 'chromium'];
let browser;
before(async () => { browser = await engine.launch(); });
after(async () => { await browser?.close(); });

async function openPage(t, path, beforeGoto) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(15000);
  // Serve only the built frontend and local fixtures. No backend is needed.
  await page.route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== 'https://invoiceflow.test') return route.abort();
    if (pathname === '/api/clients' && route.request().method() === 'POST') {
      return route.fulfill({ json: { client, tempPassword: 'synthetic-test-value' } });
    }
    if (route.request().method() !== 'GET') return route.abort();
    if (pathname === path) return route.fulfill({ path: 'dist/index.html' });
    if (/^\/assets\/[\w.-]+\.(css|js|woff2)$/.test(pathname)) return route.fulfill({ path: 'dist' + pathname });
    if (responses[pathname]) return route.fulfill({ json: responses[pathname] });
    return route.abort();
  });
  // Later-registered routes take precedence, so a test can override a
  // fixture (e.g. delay notifications) before the first request fires.
  if (beforeGoto) await beforeGoto(page);
  await page.goto('https://invoiceflow.test' + path);
  return page;
}

async function openDialog(t, path, name) {
  const page = await openPage(t, path);
  const opener = page.getByRole('button', { name, exact: true });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  return { page, dialog, opener };
}

async function assertFocused(locator) {
  const actual = await locator.evaluate(el => el === document.activeElement ? null : document.activeElement.tagName);
  assert.equal(actual, null, 'Expected focus on ' + locator + ', got ' + actual);
}

for (const [path, name] of [
  ['/freelancer/clients', 'Add client'],
  ['/freelancer/clients', 'Edit'],
  ['/freelancer/invoices/sample', 'Record payment'],
]) {
  test(name + ' keeps keyboard focus inside until Escape', async t => {
    const { page, dialog, opener } = await openDialog(t, path, name);
    await assertFocused(dialog.locator('input').first());
    await page.keyboard.press('Shift+Tab');
    const close = dialog.getByRole('button', { name: 'Close dialog' });
    await assertFocused(close);
    await page.keyboard.press('Shift+Tab');
    await assertFocused(dialog.getByRole('button', { name: 'Cancel' }));
    await page.keyboard.press('Tab');
    await assertFocused(close);
    await page.keyboard.press('Tab');
    await assertFocused(dialog.locator('input').first());
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await assertFocused(opener);
  });
}

test('typing does not reset focus and pointer controls still work', async t => {
  const { page, dialog, opener } = await openDialog(t, '/freelancer/clients', 'Add client');
  const email = dialog.locator('input[type=email]');
  await email.click();
  await page.keyboard.type('client@example.test');
  await assertFocused(email);
  assert.equal(await email.inputValue(), 'client@example.test');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await dialog.waitFor({ state: 'detached' });
  await assertFocused(opener);
  await opener.click();
  await dialog.waitFor();
  await page.mouse.click(5, 5);
  await dialog.waitFor({ state: 'detached' });
  await assertFocused(opener);
});

test('Escape falls back to main if the opener disappears', async t => {
  const { page, dialog } = await openDialog(t, '/freelancer/clients', 'Add client');
  await page.locator('button').filter({ hasText: 'Add client' }).evaluate(button => button.remove());
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await assertFocused(page.getByRole('main'));
});

test('the confirmation after Add client returns focus to the original opener', async t => {
  const { page, dialog, opener } = await openDialog(t, '/freelancer/clients', 'Add client');
  await dialog.locator('input').first().fill(client.name);
  await dialog.locator('input[type=email]').fill(client.email);
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('dialog', { name: 'Client login created' }).waitFor();
  const close = dialog.getByRole('button', { name: 'Close dialog' });
  await assertFocused(close);
  await page.keyboard.press('Shift+Tab');
  await assertFocused(dialog.getByRole('button', { name: 'Done' }));
  await page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'detached' });
  await assertFocused(opener);
});

for (const [scenario, amount, moveFocus] of [
  ['moves focus to main after full payment', 10000, false],
  ['keeps focus on Download PDF after the user moves there', 10000, true],
  ['keeps focus on Record payment after partial payment', 2500, false],
]) {
  test('delayed invoice refresh ' + scenario, async t => {
    const { page, dialog, opener } = await openDialog(t, '/freelancer/invoices/sample', 'Record payment');
    const url = 'https://invoiceflow.test/api/invoices/sample';
    const { invoice, ledgerEntries } = responses['/api/invoices/sample'];
    const status = amount === invoice.total ? 'PAID' : 'PARTIALLY_PAID';
    const payment = { _id: 'payment', amount, method: 'UPI', status: 'COMPLETED' };
    let submitted;
    await page.route(url + '/payments', route => {
      submitted = route.request();
      return route.fulfill({ json: { payment, invoiceStatus: status, remainingBalance: invoice.total - amount } });
    });

    // Let the dialog close and restore focus before resolving the refresh.
    const refresh = Promise.withResolvers();
    await page.route(url, async route => {
      await refresh.promise;
      return route.fulfill({ json: {
        invoice: { ...invoice, status }, payments: [payment],
        ledgerEntries: [...ledgerEntries, { _id: 'credit', type: 'PAYMENT', direction: 'CREDIT', amount }],
      } });
    });
    const download = page.getByRole('button', { name: 'Download PDF' });
    const pending = page.waitForRequest(url);
    try {
      if (status === 'PARTIALLY_PAID') await dialog.getByRole('spinbutton').fill('25.00');
      await dialog.getByRole('button', { name: 'Record payment' }).press('Enter');
      assert.equal((await pending).method(), 'GET');
      assert.equal(submitted.method(), 'POST');
      assert.equal(submitted.postDataJSON().amount, amount);
      await dialog.waitFor({ state: 'detached' });
      await assertFocused(opener);
      if (moveFocus) {
        await page.keyboard.press('Shift+Tab');
        await assertFocused(download);
      }
    } finally {
      refresh.resolve();
    }

    await page.getByText(status.replace('_', ' '), { exact: true }).waitFor();
    assert.equal(await opener.count(), status === 'PAID' ? 0 : 1);
    await assertFocused(moveFocus ? download : status === 'PAID' ? page.getByRole('main') : opener);
  });
}

test('mobile dashboard supports period comparisons, quick add and overdue drill-down', async t => {
  const page = await openPage(t, '/freelancer');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByLabel('Revenue period').selectOption('3');
  assert.equal(await page.locator('.comparisons strong').first().innerText(), '₹300');
  await page.getByRole('link', { name: 'Add client' }).press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await assertFocused(dialog.locator('input').first());
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Dashboard' }).click();
  const request = page.waitForRequest(req => req.url().includes('view=overdue'));
  await page.getByRole('link', { name: /Overdue/ }).press('Enter');
  await request;
  await page.getByRole('link', { name: 'TEST', exact: true }).waitFor();
  assert.equal(await page.getByLabel('Show').inputValue(), 'overdue');
  assert.ok(await page.locator('.card').evaluate(el => el.scrollWidth <= el.clientWidth));
});

test('editor recovers local work and reapplies a named template without changing the due date', async t => {
  const page = await openPage(t, '/freelancer/invoices/new');
  await page.getByLabel('Description').fill('Design');
  await page.getByLabel('Qty').fill('2');
  await page.getByLabel('Unit price').fill('125');
  await page.getByLabel('Discount').fill('10');
  await page.getByLabel('Tax rate').fill('18');
  await page.locator('.templates summary').click();
  await page.getByLabel('Template name').fill('Design services');
  await page.getByRole('button', { name: 'Save template' }).click();
  await page.getByText('Saved Design services').waitFor();
  await page.getByLabel('Due date').fill('2030-02-15');
  await page.getByLabel('Discount').fill('0');
  await page.reload();
  await page.getByText('Autosaved in this browser').waitFor();
  assert.equal(await page.getByLabel('Discount').inputValue(), '0');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Apply' }).click();
  assert.equal(await page.getByLabel('Due date').inputValue(), '2030-02-15');
  assert.match(await page.locator('.paper').innerText(), /265\.50/);
});

test('workspace search shows loading, empty and error states, separate from a delayed notifications failure', async t => {
  const vendorRequested = Promise.withResolvers();
  const releaseVendor = Promise.withResolvers();
  const emptyRequested = Promise.withResolvers();
  const releaseEmpty = Promise.withResolvers();
  const failRequested = Promise.withResolvers();
  const releaseFail = Promise.withResolvers();
  const notificationsRequested = Promise.withResolvers();
  const releaseNotifications = Promise.withResolvers();
  const queries = [];

  const page = await openPage(t, '/freelancer/expenses', async page => {
    // Notifications stay pending from page load until released below, then
    // fail with 503. Search results are likewise held per query.
    await page.route('https://invoiceflow.test/api/workspace/notifications', async route => {
      notificationsRequested.resolve();
      await releaseNotifications.promise;
      return route.fulfill({ status: 503, json: { message: 'Synthetic notifications failure' } });
    });
    await page.route('https://invoiceflow.test/api/workspace/search*', async route => {
      const query = new URL(route.request().url()).searchParams.get('q');
      queries.push(query);
      if (query === 'Synthetic vendor') {
        vendorRequested.resolve();
        await releaseVendor.promise;
        return route.fulfill({ json: [{ label: 'Synthetic vendor', detail: 'Expense', to: '/freelancer/expenses' }] });
      }
      if (query === 'Nothing here') {
        emptyRequested.resolve();
        await releaseEmpty.promise;
        return route.fulfill({ json: [] });
      }
      if (query === 'Broken lookup') {
        failRequested.resolve();
        await releaseFail.promise;
        return route.fulfill({ status: 503, json: { message: 'Synthetic search failure' } });
      }
      return route.fulfill({ json: [] });
    });
  });

  try {
    await page.getByRole('heading', { name: 'Expenses', exact: true }).waitFor();
    await notificationsRequested.promise;
    // Open Search before ever opening Notifications, while the initial
    // notifications request is still delayed.
    await page.getByRole('button', { name: 'Search workspace' }).click();
    const search = page.getByRole('searchbox', { name: 'Search', exact: true });
    await search.waitFor();
    // Static navigation shortcuts are visible before typing.
    assert.equal(await page.getByRole('link', { name: /Invoices/ }).count() >= 1, true);

    // Fail the search first, then let the delayed notifications request
    // fail too: its error must not replace "Search unavailable." here.
    await search.fill('Broken lookup');
    await page.getByText('Searching…', { exact: true }).waitFor();
    await failRequested.promise;
    releaseFail.resolve();
    await page.getByText('Search unavailable.', { exact: true }).waitFor();
    const notificationsFailed = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/workspace/notifications' && response.status() === 503);
    releaseNotifications.resolve();
    await notificationsFailed;
    // Give the failure a chance to (incorrectly) render inside Search.
    for (let i = 0; i < 20; i++) {
      assert.equal(await page.getByText('Search unavailable.', { exact: true }).count(), 1);
      assert.equal(await page.getByText('Could not load notifications.', { exact: true }).count(), 0);
      await page.waitForTimeout(25);
    }

    // Delayed record lookup: loading, not "No matches", while pending.
    await search.fill('Synthetic vendor');
    await page.getByText('Searching…', { exact: true }).waitFor();
    assert.equal(await page.getByText('No matches', { exact: true }).count(), 0);
    await vendorRequested.promise;
    assert.equal(await page.getByText('Searching…', { exact: true }).count(), 1);
    assert.equal(await page.getByText('No matches', { exact: true }).count(), 0);
    releaseVendor.resolve();
    await page.getByText('Synthetic vendor', { exact: true }).waitFor();
    assert.equal(await page.getByText('Searching…', { exact: true }).count(), 0);

    // Completed empty lookup: only now is "No matches" shown.
    await search.fill('Nothing here');
    await page.getByText('Searching…', { exact: true }).waitFor();
    assert.equal(await page.getByText('No matches', { exact: true }).count(), 0);
    await emptyRequested.promise;
    releaseEmpty.resolve();
    await page.getByText('No matches', { exact: true }).waitFor();
    assert.equal(await page.getByText('Searching…', { exact: true }).count(), 0);

    // Failed lookup: error replaces loading, with no empty state.
    await search.fill('Broken lookup');
    await page.getByText('Searching…', { exact: true }).waitFor();
    assert.equal(await page.getByText('No matches', { exact: true }).count(), 0);
    await failRequested.promise;
    releaseFail.resolve();
    await page.getByText('Search unavailable.', { exact: true }).waitFor();
    assert.equal(await page.getByText('Searching…', { exact: true }).count(), 0);
    assert.equal(await page.getByText('No matches', { exact: true }).count(), 0);

    // Clearing the field removes the obsolete error and restores shortcuts.
    await search.fill('');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText('Search unavailable.', { exact: true }).count(), 0);
    assert.equal(await page.getByText('No matches', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('link', { name: /Invoices/ }).count() >= 1, true);

    // Changing the query also clears an old error immediately.
    await search.fill('Broken lookup');
    await page.getByText('Searching…', { exact: true }).waitFor();
    await page.getByText('Search unavailable.', { exact: true }).waitFor();
    await search.fill('Invoices');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText('Search unavailable.', { exact: true }).count(), 0);
    await search.fill('Broken lookup');
    await page.getByText('Search unavailable.', { exact: true }).waitFor();
    // Closing and reopening the dialog also resets the obsolete error.
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('button', { name: 'Search workspace' }).click();
    await search.waitFor();
    assert.equal(await search.inputValue(), '');
    assert.equal(await page.getByText('Search unavailable.', { exact: true }).count(), 0);
    await search.fill('Invoices');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText('Search unavailable.', { exact: true }).count(), 0);

    // The notifications error belongs to Notifications: it shows there,
    // without the search error, on a fresh (still failing) fetch.
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('button', { name: /Notifications/ }).click();
    await page.getByText('Could not load notifications.', { exact: true }).waitFor();
    assert.equal(await page.getByText('Search unavailable.', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Close dialog' }).click();

    // The static Invoices shortcut stays usable and Enter navigates to it,
    // whether or not the 220ms debounced lookup fires first.
    await page.getByRole('button', { name: 'Search workspace' }).click();
    await search.waitFor();
    await search.fill('Invoices');
    await search.press('Enter');
    await page.waitForURL('https://invoiceflow.test/freelancer/invoices');

    // 'Invoices' lookups are optional: the 220ms debounce may or may not
    // fire before the query changes or Enter navigates, so filter those
    // out and compare the remaining sequence exactly.
    assert.deepEqual(queries.filter(query => query !== 'Invoices'),
      ['Broken lookup', 'Synthetic vendor', 'Nothing here', 'Broken lookup', 'Broken lookup', 'Broken lookup']);
  } finally {
    releaseVendor.resolve();
    releaseEmpty.resolve();
    releaseFail.resolve();
    releaseNotifications.resolve();
  }
});
