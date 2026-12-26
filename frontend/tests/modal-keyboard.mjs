// Run "npx playwright install chromium --only-shell" once, then "npm run test:modal".
// To check another installed engine, set MODAL_BROWSER to firefox or webkit.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, firefox, webkit } from 'playwright';

const client = { _id: 'sample', name: 'Example', email: 'client@example.test' };
const responses = {
  '/api/auth/me': { user: { role: 'FREELANCER', name: 'Example' } },
  '/api/clients': { clients: [client] },
  '/api/invoices/sample': {
    invoice: { _id: 'sample', number: 'TEST', status: 'SENT', items: [], client },
    ledgerEntries: [], payments: [],
  },
};

const engine = { chromium, firefox, webkit }[process.env.MODAL_BROWSER || 'chromium'];
let browser;
before(async () => { browser = await engine.launch(); });
after(async () => { await browser?.close(); });

async function openDialog(t, path, name) {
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
    if (/^\/assets\/[\w.-]+\.(css|js)$/.test(pathname)) return route.fulfill({ path: 'dist' + pathname });
    if (responses[pathname]) return route.fulfill({ json: responses[pathname] });
    return route.abort();
  });
  await page.goto('https://invoiceflow.test' + path);
  const opener = page.getByRole('button', { name, exact: true });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  return { page, dialog, opener };
}

async function assertFocused(locator) {
  assert.ok(await locator.evaluate(el => el === document.activeElement), 'Expected focus on ' + locator);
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
