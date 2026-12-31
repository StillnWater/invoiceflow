import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { chromium } from 'playwright';
import api from '../demo/api.js';
import { createSnapshot } from '../demo/fixtures.js';

const files = new Set(['index.html', ...(await readdir('dist-demo/assets')).map(name => 'assets/' + name)]);
const artifact = process.env.DEMO_SCREENSHOTS_DIR;
const executablePath = process.env.DEMO_CHROMIUM_EXECUTABLE;
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' };
const failures = [];
const server = createServer(async (req, res) => {
  const file = req.url === '/preview/' ? 'index.html' : req.url.slice('/preview/'.length);
  if (req.method !== 'GET' || !req.url.startsWith('/preview/') || !files.has(file)) {
    failures.push(req.method + ' ' + req.url);
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': mime[file.split('.').pop()] || 'application/octet-stream' });
  res.end(await readFile(join('dist-demo', file)));
});
let browser, origin;
before(async () => {
  await new Promise(resolve => server.listen(Number(process.env.DEMO_TEST_PORT || 0), '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
  if (artifact) await mkdir(artifact, { recursive: true });
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  assert.deepEqual(failures, []);
});

test('synthetic dashboard, invoice details and statements reconcile to one ledger', async () => {
  const { invoices, clients, payments, entries, collection, summary } = createSnapshot(new Date('2026-12-29T13:00:00Z'));
  assert.ok(clients.every(c => c.email.endsWith('@example.invalid')));
  assert.equal(invoices.length, 14);
  const all = collection(invoices);
  assert.equal(summary().kpis.totalInvoiced, all.invoiced);
  assert.equal(summary().kpis.totalCollected, all.collected);
  assert.equal(summary().kpis.outstanding, all.outstanding);
  assert.equal(summary().kpis.overdueAmount, 5300000);
  assert.equal(summary().kpis.overdueCount, 2);
  assert.equal(all.outstanding, 9800000);
  assert.equal(payments.reduce((n, p) => n + p.amount, 0), all.collected);
  assert.equal(entries.reduce((n, e) => n + (e.direction === 'DEBIT' ? e.amount : -e.amount), 0), all.outstanding);
  assert.equal(summary().monthlyRevenue.reduce((n, m) => n + m.invoiced, 0), all.invoiced);
  assert.equal(summary().statusBreakdown.reduce((n, row) => n + row.count, 0), 13);
  assert.equal(all.invoices.filter(i => ['PAID', 'VOID', 'DRAFT'].includes(i.status)).every(i => !i.balance), true);
});

test('no mutation or unknown API endpoints, each response independently cloned', async () => {
  for (const method of ['post', 'put', 'patch', 'delete']) {
    await assert.rejects(api[method]('/invoices/sample-01/send', {}), /Changes are disabled/);
  }
  for (const url of ['https://example.invalid/api', '//example.invalid/api', '/auth/me', '/workspace', '/invoices/sample-01/pdf', '/payments/any/receipt']) {
    await assert.rejects(api.get(url), /Unavailable/);
  }
  await assert.rejects(api.get('/invoices/unknown'), /not found/);
  const { data } = await api.get('/invoices?view=outstanding');
  assert.equal(data.total, 3);
  data.invoices[0].number = 'tampered';
  assert.notEqual((await api.get('/invoices?view=outstanding')).data.invoices[0].number, 'tampered');
  assert.equal((await api.get('/clients?archived=true')).data.clients.length, 1);
  assert.equal((await api.get('/clients?archived=false')).data.clients.length, 4);
  assert.equal((await api.get('/invoices?status=PAID&sort=total&order=asc')).data.invoices[0].total, 2200000);
  await assert.rejects(api.get('/invoices?from=2026-02-31'), /Invalid date/);
  await assert.rejects(api.get('/clients/atlas/statement?startDate=2026-12-03&endDate=2026-12-01'), /Invalid date/);
  await assert.rejects(api.get('/invoices?page=-1'), /Invalid page/);
});
async function visit(t, viewport) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  t.after(() => context.close());
  const page = await context.newPage();
  const unexpected = [], errors = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.pathname === '/preview/' ? 'index.html' : url.pathname.slice('/preview/'.length);
    if (url.origin !== origin || route.request().method() !== 'GET' || !url.pathname.startsWith('/preview/') || !files.has(file)) {
      unexpected.push(route.request().method() + ' ' + url.href);
      return route.abort();
    }
    return route.continue();
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('invoiceflow-theme', 'dark');
    sessionStorage.setItem('invoiceflow-owner', 'SENTINEL');
    sessionStorage.setItem('invoiceflow-currency', 'USD');
  });
  await page.goto(origin + '/preview/');
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  await page.getByText('Total invoiced', { exact: true }).waitFor();
  assert.equal(await page.getByText('READ-ONLY DEMO').count(), 1);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await page.locator('a[href^="mailto:"],input[type=password],input[type=file],form').count(), 0);
  t.after(() => { assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); });
  return page;
}
async function shot(page, name) {
  if (artifact) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(artifact, name + '.png'), animations: 'disabled' });
  }
}
test('desktop tour: filter, detail, client statement, page navigation, reset and isolation', async t => {
  const page = await visit(t, { width: 1440, height: 1000 });
  assert.equal(await page.getByRole('button', { name: 'Customize' }).count(), 0);
  await shot(page, 'demo-dashboard-desktop');
  await page.getByRole('combobox', { name: 'Revenue period' }).selectOption('3');
  await page.getByRole('button', { name: 'Payments', exact: true }).click();
  await page.getByRole('link', { name: 'Explore outstanding invoices' }).click();
  await page.getByRole('heading', { name: 'Invoices (3)' }).waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Show' }).inputValue(), 'outstanding');
  assert.equal(await page.getByRole('link', { name: 'New invoice' }).count(), 0);
  await shot(page, 'demo-outstanding-desktop');
  await page.getByRole('searchbox', { name: 'Search invoices' }).fill('Northstar');
  await page.getByRole('heading', { name: 'Invoices (1)' }).waitFor();
  await page.getByRole('link', { name: 'DEMO-1013' }).click();
  await page.getByRole('heading', { name: /DEMO-1013/ }).waitFor();
  assert.match(await page.getByText('Balance due:', { exact: false }).innerText(), /25,000/);
  assert.equal(await page.getByRole('button', { name: /Record payment|Void|Download PDF|Receipt|Send/ }).count(), 0);
  await page.getByRole('heading', { name: 'Ledger entries (append-only)' }).waitFor();
  await shot(page, 'demo-invoice-detail-desktop');
  await page.getByRole('navigation').getByRole('link', { name: 'Clients' }).click();
  await page.getByRole('link', { name: 'Atlas Studio' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /Add client|Edit|Archive|Unarchive/ }).count(), 0);
  await page.getByRole('link', { name: 'Atlas Studio' }).click();
  await page.getByRole('heading', { name: 'Atlas Studio' }).waitFor();
  assert.equal(await page.locator('a[href^="mailto:"]').count(), 0);
  await page.getByRole('link', { name: 'View statement' }).click();
  await page.getByRole('heading', { name: 'Statement — Atlas Studio' }).waitFor();
  assert.match(await page.getByText('Closing balance:', { exact: false }).innerText(), /45,000/);
  await shot(page, 'demo-client-statement-desktop');
  await page.getByRole('navigation').getByRole('link', { name: 'Invoices' }).click();
  await page.getByRole('heading', { name: 'Invoices (14)' }).waitFor();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByText('Page 2 of 2').waitFor();
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Revenue period' }).inputValue(), '6');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await shot(page, 'demo-dashboard-dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.deepEqual(await page.evaluate(() => [localStorage.getItem('invoiceflow-theme'), sessionStorage.getItem('invoiceflow-owner'), sessionStorage.getItem('invoiceflow-currency')]), ['dark', 'SENTINEL', 'USD']);
  assert.equal(await page.evaluate(() => fetch('./api/auth/me').then(() => false, () => true)), true);
});
test('narrow tour: no overflow, keyboard skip, sorting, archived clients and guide', async t => {
  const page = await visit(t, { width: 390, height: 844 });
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  assert.equal(await noOverflow(), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.getByRole('link', { name: 'Skip to content' }).evaluate(e => e === document.activeElement), true);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#demo-content').evaluate(e => e === document.activeElement), true);
  await shot(page, 'demo-dashboard-mobile');
  await page.getByRole('navigation').getByRole('link', { name: 'Invoices' }).click();
  await page.getByRole('heading', { name: 'Invoices (14)' }).waitFor();
  await page.getByRole('combobox', { name: 'Sort invoices' }).selectOption('total:asc');
  await page.getByRole('link', { name: 'DEMO-1003' }).waitFor();
  assert.equal(await noOverflow(), true);
  await shot(page, 'demo-invoices-mobile');
  await page.goto(origin + '/preview/#/freelancer/clients?add=1');
  await page.getByRole('link', { name: 'Atlas Studio' }).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.getByRole('checkbox', { name: 'Show archived' }).check();
  await page.getByRole('link', { name: 'Paper Kite Archive' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Atlas Studio' }).count(), 0);
  assert.equal(await noOverflow(), true);
  await page.getByRole('button', { name: 'Guide' }).click();
  await page.getByRole('heading', { name: 'Your freelance finances, in one place.' }).waitFor();
});
for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`keyboard navigation keeps focus and names each page at ${viewport.width}px`, async t => {
    const page = await visit(t, viewport);
    const focused = locator => locator.evaluate(e => e === document.activeElement);
    const follow = async (link, title) => {
      await link.focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(expected => document.title === expected, title + ' | InvoiceFlow demo');
      assert.equal(await focused(page.getByRole('main', { name: title, exact: true })), true);
    };
    assert.equal(await page.title(), 'Dashboard | InvoiceFlow demo');
    assert.equal(await focused(page.locator('body')), true);

    await follow(page.getByRole('link', { name: 'Explore outstanding invoices' }), 'Invoices');
    await page.keyboard.press('Tab');
    assert.equal(await focused(page.getByRole('button', { name: 'Guide' })), true);

    const search = page.getByRole('searchbox', { name: 'Search invoices' });
    await search.focus();
    await search.fill('Northstar');
    await page.getByRole('heading', { name: 'Invoices (1)' }).waitFor();
    assert.equal(await focused(search), true);
    const show = page.getByRole('combobox', { name: 'Show' });
    await show.focus();
    await show.selectOption('');
    await page.waitForFunction(() => !location.hash.includes('outstanding'));
    assert.equal(await focused(show), true);
    const theme = page.getByRole('button', { name: /Switch to (dark|light) mode/ });
    await theme.focus();
    await page.keyboard.press('Enter');
    await page.locator('html[data-theme=dark]').waitFor();
    assert.equal(await focused(theme), true);

    await follow(page.getByRole('link', { name: 'DEMO-1013' }), 'Invoice details');
    const nav = page.getByRole('navigation', { name: 'Demo navigation' });
    await follow(nav.getByRole('link', { name: 'Clients' }), 'Clients');
    await follow(page.getByRole('link', { name: 'Atlas Studio' }), 'Client payments');
    await follow(page.getByRole('link', { name: 'View statement' }), 'Client statement');
    await follow(nav.getByRole('link', { name: 'Payments' }), 'Payments');
    await page.goBack();
    await page.waitForFunction(() => document.title === 'Client statement | InvoiceFlow demo');
    assert.equal(await focused(page.getByRole('main')), true);
  });
}
