// Shared synthetic client-filter regressions, registered by either browser suite.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const origin = 'https://invoiceflow.test';
const path = '/freelancer/clients';
const client = (name, archived = false) => ({
  _id: name, name, email: `${name}@example.test`, archived,
});
async function setup(t, browser) {
  const page = await browser.newPage();
  const pending = [];
  const requests = [];
  const deliveries = [];
  let archiveGate;
  page.setDefaultTimeout(5000);
  t.after(async () => {
    for (const delivery of deliveries) delivery.resolve({ json: { clients: [] } });
    archiveGate?.release.resolve();
    await page.close();
  });

  function nextRequest(archived) {
    const request = Promise.withResolvers();
    pending.push({ archived, request });
    return request.promise;
  }

  function delayArchive() {
    archiveGate = { requested: Promise.withResolvers(), release: Promise.withResolvers() };
    return { requested: archiveGate.requested.promise, release: archiveGate.release.resolve };
  }

  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const method = route.request().method();
    if (method === 'GET' && url.pathname === path) return route.fulfill({ path: 'dist/index.html' });
    if (method === 'GET' && /^\/assets\/[\w.-]+\.(css|js)$/.test(url.pathname)) return route.fulfill({ path: 'dist' + url.pathname });
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: { role: 'FREELANCER', name: 'Example' } } });
    if (url.pathname === '/api/workspace') return route.fulfill({ json: {
      business: {}, owner: { name: 'Example' }, teams: [], hidden: [], permissions: [],
    } });
    if (url.pathname === '/api/workspace/notifications') return route.fulfill({ json: [] });
    if (url.pathname === '/api/clients' && method === 'POST') return route.fulfill({ json: { client: client('Added') } });
    if (url.pathname === '/api/clients/Active' && method === 'PUT') return route.fulfill({ json: { client: client('Edited') } });
    if (url.pathname === '/api/clients/Active/archive' && method === 'PATCH') {
      if (archiveGate) {
        archiveGate.requested.resolve();
        await archiveGate.release.promise;
      }
      return route.fulfill({ json: { client: client('Active', true) } });
    }
    if (url.pathname !== '/api/clients' || method !== 'GET') return route.abort();
    const archived = url.searchParams.get('archived') === 'true';
    requests.push(archived);
    const expected = pending.shift();
    if (!expected || expected.archived !== archived) {
      expected?.request.reject(new Error(`Unexpected client request: archived=${archived}`));
      return route.abort();
    }
    const delivery = Promise.withResolvers();
    deliveries.push(delivery);
    const finished = Promise.withResolvers();
    const req = route.request();
    const settled = Promise.race([
      page.waitForEvent('requestfinished', { predicate: r => r === req }),
      page.waitForEvent('requestfailed', { predicate: r => r === req }),
    ]);
    // Avoid unhandled rejections if a regression's assertion stops the test early.
    settled.catch(() => {});
    expected.request.resolve({
      async respond(clients, error) {
        delivery.resolve(error ? { status: 500, json: { message: error } } : { json: { clients } });
        await finished.promise;
        await settled;
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      },
    });
    try {
      await route.fulfill(await delivery.promise);
    } catch (error) {
      if (!req.failure() && !page.isClosed()) throw error;
    } finally {
      finished.resolve();
    }
  });

  const first = nextRequest(false);
  await page.goto(origin + path);
  await (await first).respond([client('Active')]);
  await page.getByText('Active', { exact: true }).waitFor();
  return { page, nextRequest, requests, delayArchive, filter: page.getByRole('checkbox', { name: 'Show archived' }) };
}

export function registerClientFilterTests(getBrowser) {
  const setupClient = t => setup(t, getBrowser());
  test('a delayed archived success cannot replace the newer active list', { timeout: 15000 }, async t => {
    const { page, nextRequest, filter } = await setupClient(t);
    const older = nextRequest(true);
    await filter.check();
    const old = await older;
    const newer = nextRequest(false);
    await filter.uncheck();
    await (await newer).respond([client('Current')]);
    await page.getByText('Current', { exact: true }).waitFor();
    await old.respond([client('Archived', true)]);
    assert.equal(await filter.isChecked(), false);
    assert.equal(await page.getByText('Current', { exact: true }).count(), 1);
    assert.equal(await page.getByText('Archived', { exact: true }).count(), 0);
  });

  test('older success arriving first stays hidden while the latest request loads', { timeout: 15000 }, async t => {
    const { page, nextRequest, filter } = await setupClient(t);
    const older = nextRequest(true);
    await filter.check();
    const old = await older;
    const newer = nextRequest(false);
    await filter.uncheck();
    const current = await newer;
    await old.respond([client('Archived', true)]);
    assert.equal(await page.getByText('Archived', { exact: true }).count(), 0);
    assert.equal(await page.getByText('Active', { exact: true }).count(), 0);
    await page.getByRole('status').filter({ hasText: 'Loading clients…' }).waitFor();
    await current.respond([client('Current')]);
    await page.getByText('Current', { exact: true }).waitFor();
  });

  test('superseded failures cannot overwrite an active result; current errors clear on refresh', { timeout: 15000 }, async t => {
    const { page, nextRequest, filter } = await setupClient(t);
    const older = nextRequest(true);
    await filter.check();
    const old = await older;
    const newer = nextRequest(false);
    await filter.uncheck();
    await (await newer).respond([client('Current')]);
    await page.getByText('Current', { exact: true }).waitFor();
    await old.respond([], 'Old request failed');
    assert.equal(await page.getByText('Old request failed', { exact: true }).count(), 0);
    const failed = nextRequest(true);
    await filter.check();
    await (await failed).respond([], 'Current request failed');
    await page.getByRole('alert').filter({ hasText: 'Current request failed' }).waitFor();
    assert.equal(await page.getByText('Current', { exact: true }).count(), 0);
    const retry = nextRequest(false);
    await filter.uncheck();
    await (await retry).respond([client('Recovered')]);
    await page.getByText('Recovered', { exact: true }).waitFor();
    assert.equal(await page.getByText('Current request failed', { exact: true }).count(), 0);
  });

  test('successful mutations refresh the current archive filter', { timeout: 15000 }, async t => {
    const { page, nextRequest, filter, requests } = await setupClient(t);
    const adding = nextRequest(false);
    await page.getByRole('button', { name: 'Add client' }).click();
    await page.getByLabel('Name *').fill('Added');
    await page.getByLabel('Email *').fill('added@example.test');
    await page.getByRole('button', { name: 'Save' }).click();
    await (await adding).respond([client('Active'), client('Added')]);
    await page.getByText('Added', { exact: true }).waitFor();
    const editing = nextRequest(false);
    await page.getByRole('row').filter({ hasText: 'Active@example.test' }).getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Name *').fill('Edited');
    await page.getByRole('button', { name: 'Save' }).click();
    await (await editing).respond([client('Active'), client('Added')]);
    await page.getByText('Active', { exact: true }).waitFor();
    const archiving = nextRequest(false);
    await page.getByRole('row').filter({ hasText: 'Active@example.test' }).getByRole('button', { name: 'Archive', exact: true }).click();
    await (await archiving).respond([client('Added')]);
    await page.getByText('Added', { exact: true }).waitFor();
    assert.equal(await page.getByText('Active', { exact: true }).count(), 0);
    const archived = nextRequest(true);
    await filter.check();
    await (await archived).respond([client('Active', true)]);
    await page.getByText('Active', { exact: true }).waitFor();
    assert.deepEqual(requests, [false, false, false, false, true]);
  });

  test('a mutation completing after a filter change refreshes the new filter', { timeout: 15000 }, async t => {
    const { page, nextRequest, filter, delayArchive, requests } = await setupClient(t);
    const mutation = delayArchive();
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await mutation.requested;
    const switched = nextRequest(true);
    await filter.check();
    await (await switched).respond([client('AlreadyArchived', true)]);
    await page.getByText('AlreadyArchived', { exact: true }).waitFor();
    const refreshed = nextRequest(true);
    mutation.release();
    await (await refreshed).respond([client('AlreadyArchived', true), client('Active', true)]);
    await page.getByText('Active', { exact: true }).waitFor();
    assert.equal(await filter.isChecked(), true);
    assert.deepEqual(requests, [false, true, true]);
  });

  test('same-filter refresh preserves focus on another client during and after archive', { timeout: 15000 }, async t => {
    const { page, nextRequest, delayArchive } = await setupClient(t);
    const mutation = delayArchive();
    // Add a second active client through the real add dialog, then refresh both rows.
    const adding = nextRequest(false);
    await page.getByRole('button', { name: 'Add client' }).click();
    await page.getByLabel('Name *').fill('Other');
    await page.getByLabel('Email *').fill('other@example.test');
    await page.getByRole('button', { name: 'Save' }).click();
    await (await adding).respond([client('Active'), client('Other')]);
    const other = page.getByRole('link', { name: 'Other', exact: true });
    await other.waitFor();
    await page.getByRole('row').filter({ hasText: 'Active@example.test' }).getByRole('button', { name: 'Archive', exact: true }).click();
    await mutation.requested;
    await other.focus();
    const refreshing = nextRequest(false);
    mutation.release();
    const refresh = await refreshing;
    assert.equal(await other.evaluate(el => document.activeElement === el), true);
    await refresh.respond([client('Other')]);
    assert.equal(await other.evaluate(el => document.activeElement === el), true);
  });

  test('archive refresh falls back to filter when the focused row disappears', { timeout: 15000 }, async t => {
    const { page, nextRequest, filter, delayArchive } = await setupClient(t);
    const mutation = delayArchive();
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await mutation.requested;
    const link = page.getByRole('link', { name: 'Active', exact: true });
    await link.focus();
    const refreshing = nextRequest(false);
    mutation.release();
    const refresh = await refreshing;
    assert.equal(await link.evaluate(el => document.activeElement === el), true);
    await refresh.respond([]);
    assert.equal(await filter.evaluate(el => document.activeElement === el), true);
  });

  test('archive refresh does not steal focus from a control outside the table', { timeout: 15000 }, async t => {
    const { page, nextRequest, filter, delayArchive } = await setupClient(t);
    const mutation = delayArchive();
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await mutation.requested;
    await page.getByRole('link', { name: 'Active', exact: true }).focus();
    const refreshing = nextRequest(false);
    mutation.release();
    const refresh = await refreshing;
    const add = page.getByRole('button', { name: 'Add client' });
    await add.focus();
    await refresh.respond([]);
    assert.equal(await add.evaluate(el => document.activeElement === el), true);
    assert.equal(await filter.isChecked(), false);
  });
}
