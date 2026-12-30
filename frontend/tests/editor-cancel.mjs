// Run npm run test:editor-cancel after installing Playwright Chromium.
// Synthetic fixtures only; no backend is needed.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

const origin = 'https://invoiceflow.test';
const client = { _id: 'sample', name: 'Example', email: 'client@example.test' };
const draft = {
  _id: 'sample', number: 'TEST', status: 'DRAFT', total: 10000, client,
  items: [{ description: 'Design', quantity: 1, unitPrice: 100 }],
  taxRate: 0, discountRate: 0, currency: 'INR', dueDate: '2030-02-15',
  notes: '', terms: '', template: 'Indigo', frequency: 'none',
};
const responses = {
  '/api/workspace': { business: {}, owner: { name: 'Example' }, teams: [], hidden: [], permissions: [] },
  '/api/workspace/notifications': [],
  '/api/auth/me': { user: { role: 'FREELANCER', name: 'Example' } },
  '/api/clients': { clients: [client] },
  '/api/quotes': { quotes: [], total: 0, pages: 1 },
  '/api/invoices': { invoices: [{ ...draft }], total: 1, pages: 1 },
  '/api/invoices/sample': { invoice: draft, ledgerEntries: [], payments: [] },
};

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function openPage(t, path) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(15000);
  await page.route('**/*', route => {
    const { origin: routeOrigin, pathname } = new URL(route.request().url());
    if (routeOrigin !== origin || route.request().method() !== 'GET') return route.abort();
    // Serve the SPA shell for any in-app route so client navigation can land.
    if (pathname.startsWith('/freelancer')) return route.fulfill({ path: 'dist/index.html' });
    if (/^\/assets\/[\w.-]+\.(css|js|woff2)$/.test(pathname)) return route.fulfill({ path: 'dist' + pathname });
    if (responses[pathname]) return route.fulfill({ json: responses[pathname] });
    return route.abort();
  });
  await page.goto(origin + path);
  return page;
}

async function cancelWithKeyboard(page) {
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  await cancel.focus();
  await page.keyboard.press('Enter');
}

// Fresh entry: no preceding in-app navigation, so Cancel uses the fallback.
for (const [path, fallback] of [
  ['/freelancer/quotes/new', '/freelancer/quotes'],
  ['/freelancer/invoices/new', '/freelancer/invoices'],
  ['/freelancer/invoices/sample/edit', '/freelancer/invoices/sample'],
]) {
  test(`Cancel leaves ${path} opened directly`, async t => {
    const page = await openPage(t, path);
    await cancelWithKeyboard(page);
    await page.waitForURL(origin + fallback);
    assert.equal(new URL(page.url()).pathname, fallback);
  });
}

// Ordinary flow: list -> editor -> Cancel returns to the list via history.
for (const [list, link, editor] of [
  ['/freelancer/quotes', 'New quote', '/freelancer/quotes/new'],
  ['/freelancer/invoices', 'New invoice', '/freelancer/invoices/new'],
]) {
  test(`Cancel returns from ${editor} to the list it was opened from`, async t => {
    const page = await openPage(t, list);
    await page.getByRole('link', { name: link, exact: true }).click();
    await page.waitForURL(origin + editor);
    await cancelWithKeyboard(page);
    await page.waitForURL(origin + list);
    assert.equal(new URL(page.url()).pathname, list);
  });
}
