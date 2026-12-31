// From frontend, run npm run build && node --test tests/admin-users.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

const origin = 'https://invoiceflow.test';
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

function users(role, page, status = 'ACTIVE') {
  const name = `${role}-${page}`;
  return {
    users: [{ _id: name, name, role, status, email: 'user@example.test', createdAt: '2026-01-01' }],
    total: role === 'CLIENT' ? 99 : 21,
    pages: role === 'CLIENT' ? 5 : 2,
  };
}

for (const outcome of ['success', 'failure']) {
  test(`an obsolete Client ${outcome} cannot change the Freelancer list`, { timeout: 20000 }, async t => {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    t.after(() => page.close());
    const client = Promise.withResolvers();
    let status = 'ACTIVE';
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/admin/users') return route.fulfill({ path: 'dist/index.html' });
      if (/^\/assets\/[\w.-]+\.(css|js)$/.test(url.pathname)) return route.fulfill({ path: 'dist' + url.pathname });
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { role: 'ADMIN', name: 'Example' } } });
      if (url.pathname === '/api/workspace') return route.fulfill({ json: {
        business: {}, owner: { name: 'Example' }, teams: [], hidden: [], permissions: [],
      } });
      if (url.pathname === '/api/workspace/notifications') return route.fulfill({ json: [] });
      if (request.method() === 'PATCH' && url.pathname === '/api/admin/users/FREELANCER-2/status') {
        status = request.postDataJSON().status;
        return route.fulfill({ json: {} });
      }
      if (url.pathname !== '/api/admin/users') return route.abort();
      const role = url.searchParams.get('role') || 'ADMIN';
      if (role === 'CLIENT') return client.resolve(route);
      return route.fulfill({ json: users(role, url.searchParams.get('page'), status) });
    });

    await page.goto(origin + '/admin/users');
    const role = page.getByLabel('Role', { exact: true });
    await page.getByText('ADMIN-1', { exact: true }).waitFor();
    await role.selectOption('CLIENT');
    const held = await client.promise;
    const loading = await page.getByText('Loading users…').isVisible();
    const oldRows = await page.locator('tbody tr').count();
    await role.selectOption('FREELANCER');
    const current = page.getByText('FREELANCER-1', { exact: true });
    await current.waitFor();
    const finished = page.waitForEvent('requestfinished', request => request === held.request());
    await held.fulfill(outcome === 'success'
      ? { json: users('CLIENT', 1) }
      : { status: 500, json: { message: 'Obsolete failure' } });
    await finished;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await current.count(), 1);
    assert.equal(await page.getByRole('alert').count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Users (21)' }).count(), 1);
    assert.equal(await page.getByText('Page 1 of 2').count(), 1);
    assert.equal(loading, true);
    assert.equal(oldRows, 0);

    await page.getByRole('button', { name: /Next/ }).click();
    await page.getByText('FREELANCER-2', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Suspend' }).click();
    await page.getByRole('button', { name: 'Reactivate' }).waitFor();
    assert.equal(await page.getByText('Page 2 of 2').count(), 1);
  });
}
