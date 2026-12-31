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

async function openUsers(t, handleUsers) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  t.after(() => page.close());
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
    if (url.pathname.startsWith('/api/admin/users')) return handleUsers(route, request, url);
    return route.abort();
  });
  await page.goto(origin + '/admin/users');
  return page;
}

for (const outcome of ['success', 'failure']) {
  test(`an obsolete Client ${outcome} cannot change the Freelancer list`, { timeout: 20000 }, async t => {
    const client = Promise.withResolvers();
    let status = 'ACTIVE';
    const page = await openUsers(t, (route, request, url) => {
      if (request.method() === 'PATCH' && url.pathname === '/api/admin/users/FREELANCER-2/status') {
        status = request.postDataJSON().status;
        return route.fulfill({ json: {} });
      }
      if (url.pathname !== '/api/admin/users') return route.abort();
      const role = url.searchParams.get('role') || 'ADMIN';
      if (role === 'CLIENT') return client.resolve(route);
      return route.fulfill({ json: users(role, url.searchParams.get('page'), status) });
    });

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

for (const destination of ['second row', 'Next', 'Search']) {
  test(`Users refresh respects focus moved to ${destination} before the status change finishes`, { timeout: 20000 }, async t => {
    const patch = Promise.withResolvers();
    const refresh = Promise.withResolvers();
    const data = users('FREELANCER', 1);
    data.users.push(users('FREELANCER', 2).users[0]);
    let first = true;
    const page = await openUsers(t, (route, request) => {
      if (request.method() === 'PATCH') return patch.resolve(route);
      if (!first) return refresh.resolve(route);
      first = false;
      return route.fulfill({ json: data });
    });

    await page.getByRole('button', { name: 'Suspend' }).first().focus();
    await page.keyboard.press('Enter');
    const pending = await patch.promise;
    await page.keyboard.press('Tab');
    if (destination === 'Next') await page.keyboard.press('Tab');
    const search = page.getByLabel('Search', { exact: true });
    if (destination === 'Search') await search.focus();
    const target = destination === 'Search' ? search : destination === 'Next'
      ? page.getByRole('button', { name: /Next/ })
      : page.getByRole('row', { name: /FREELANCER-2/ }).getByRole('button', { name: 'Suspend' });
    const focused = el => document.activeElement === el;
    assert.equal(await target.evaluate(focused), true);
    await pending.fulfill({ json: {} });
    const request = await refresh.promise;
    await page.getByText('Loading users…').waitFor();
    assert.equal(await page.locator('tbody tr').count(), 0);
    const during = destination === 'Search' ? search : page.getByRole('region', { name: 'User results' });
    assert.equal(await during.evaluate(focused), true);
    data.users[0].status = 'SUSPENDED';
    await request.fulfill({ json: data });
    await page.getByRole('button', { name: 'Reactivate' }).waitFor();
    assert.equal(await target.evaluate(focused), true);
  });
}

for (const action of ['Next', 'Suspend', 'move away']) {
  test(`keyboard focus during a Users refresh: ${action}`, { timeout: 20000 }, async t => {
    const held = Promise.withResolvers();
    const data = (number, status) => ({ ...users('FREELANCER', number, status), pages: 3, total: 45 });
    let first = true;
    const page = await openUsers(t, (route, request) => {
      if (request.method() === 'PATCH') return route.fulfill({ json: {} });
      if (!first) return held.resolve(route);
      first = false;
      return route.fulfill({ json: data(1, 'ACTIVE') });
    });
    const next = action === 'Next';
    const button = page.getByRole('button', { name: next ? /Next/ : 'Suspend' });
    await button.focus();
    await page.keyboard.press('Enter');
    const request = await held.promise;
    await page.getByText('Loading users…').waitFor();
    assert.equal(await page.locator('tbody tr').count(), 0);
    assert.equal(await page.getByText('Page 1 of 3').count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Users (45)' }).count(), 0);
    const search = page.getByLabel('Search', { exact: true });
    if (action === 'move away') await search.focus();
    else assert.equal(await page.evaluate(() => document.activeElement === document.body), false);
    await request.fulfill({ json: next ? data(2, 'ACTIVE') : data(1, 'SUSPENDED') });
    await page.getByText(next ? 'Page 2 of 3' : 'Reactivate', { exact: true }).waitFor();
    const target = action === 'move away' ? search : page.getByRole('button', { name: next ? /Next/ : 'Reactivate' });
    assert.equal(await target.evaluate(el => document.activeElement === el), true);
  });
}
