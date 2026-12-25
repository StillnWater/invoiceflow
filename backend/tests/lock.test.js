import { it } from 'node:test';
import assert from 'node:assert/strict';
import { acquireLock, releaseLock, withLock } from '../src/utils/lock.js';

it('removes expired lock waiters and allows later operations to acquire the lock', async () => {
  await acquireLock('synthetic');
  await assert.rejects(acquireLock('synthetic', 5), /timeout/);
  const next = withLock('synthetic', async () => 'acquired', 100);
  releaseLock('synthetic');
  assert.equal(await next, 'acquired');
});
