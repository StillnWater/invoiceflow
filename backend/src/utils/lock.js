/**
 * Simple in-memory lock manager for per-invoice concurrency.
 * Wraps async operations so only one can run at a time per lock key.
 */

const locks = new Map();
const lockQueues = new Map();

export const acquireLock = (key, timeoutMs = 30000) => {
  return new Promise((resolve, reject) => {
    // If lock is not held, acquire it immediately
    if (!locks.has(key)) {
      locks.set(key, true);
      return resolve();
    }

    // Lock is held, queue the request
    if (!lockQueues.has(key)) {
      lockQueues.set(key, []);
    }

    const queue = lockQueues.get(key);
    const waiter = { resolve, reject, timer: null };
    waiter.timer = setTimeout(() => {
      const index = queue.indexOf(waiter);
      if (index >= 0) queue.splice(index, 1);
      reject(new Error('Lock acquisition timeout'));
    }, timeoutMs);

    queue.push(waiter);
  });
};

export const releaseLock = (key) => {
  // Process next in queue if any
  if (lockQueues.has(key) && lockQueues.get(key).length > 0) {
    const next = lockQueues.get(key).shift();
    clearTimeout(next.timer);
    next.resolve();
  } else {
    locks.delete(key);
    if (lockQueues.has(key) && lockQueues.get(key).length === 0) {
      lockQueues.delete(key);
    }
  }
};

export const withLock = async (key, fn, timeoutMs = 30000) => {
  await acquireLock(key, timeoutMs);
  try {
    return await fn();
  } finally {
    releaseLock(key);
  }
};