import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { readWithRetry } from '../src/lib/readWithRetry.ts';

async function advance(t, milliseconds) {
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(milliseconds);
  await new Promise(resolve => setImmediate(resolve));
}

test('goal RPC recovers from 503 and 502 with a bounded retry budget', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const goals = [{ id: 'goal-1', count: 4 }];
  let calls = 0;
  const client = createClient('https://example.supabase.co', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (_url, options) => {
      assert.equal(options.method, 'GET');
      calls++;
      return new Response(JSON.stringify(calls < 3 ? { message: 'Temporarily unavailable' } : goals), {
        status: calls === 1 ? 503 : calls === 2 ? 502 : 200,
        headers: { 'Content-Type': 'application/json' },
      });
    } },
  });
  const result = readWithRetry(signal => client.rpc('get_goal_results', { p_archived: false }, { get: true })
    .retry(false).abortSignal(signal), new AbortController().signal);
  await advance(t, 1000);
  await advance(t, 2000);
  assert.deepEqual(await result, goals);
  assert.equal(calls, 3);
});

test('stops after three attempts on temporary failures', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const error = { message: 'Unavailable' };
  const result = readWithRetry(async () => {
    calls++;
    return { data: null, error, status: 503 };
  }, new AbortController().signal);
  const rejected = assert.rejects(result, actual => actual === error);
  await advance(t, 1000);
  await advance(t, 2000);
  await rejected;
  assert.equal(calls, 3);
});

test('does not retry authentication, permission, or invalid-query failures', async () => {
  for (const status of [400, 401, 403, 404]) {
    let calls = 0;
    const error = { message: 'Permanent error' };
    await assert.rejects(readWithRetry(async () => {
      calls++;
      return { data: null, error, status };
    }, new AbortController().signal), actual => actual === error);
    assert.equal(calls, 1);
  }
});

test('recovers from fetch rejection and SDK network-error responses', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const result = readWithRetry(async () => {
    calls++;
    if (calls === 1) throw new TypeError('Failed to fetch');
    if (calls === 2) return { data: null, error: { message: 'Load failed' }, status: 0 };
    return { data: [], error: null, status: 200 };
  }, new AbortController().signal);
  await advance(t, 1000);
  await advance(t, 2000);
  assert.deepEqual(await result, []);
});

test('times out a stalled read and retries with a fresh signal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const result = readWithRetry(signal => {
    calls++;
    if (calls === 1) return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    assert.equal(signal.aborted, false);
    return Promise.resolve({ data: 'recovered', error: null, status: 200 });
  }, new AbortController().signal);
  await advance(t, 12_000);
  await advance(t, 1000);
  assert.equal(await result, 'recovered');
  assert.equal(calls, 2);
});

test('cancels an in-flight read without retrying', async () => {
  const controller = new AbortController();
  let calls = 0;
  const result = readWithRetry(signal => {
    calls++;
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  }, controller.signal);
  const rejected = assert.rejects(result, { name: 'AbortError' });
  controller.abort();
  await rejected;
  assert.equal(calls, 1);
});

test('cancels during backoff without sending another read', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controller = new AbortController();
  let calls = 0;
  const result = readWithRetry(async () => {
    calls++;
    return { data: null, error: { message: 'Unavailable' }, status: 503 };
  }, controller.signal);
  const rejected = assert.rejects(result, { name: 'AbortError' });
  await advance(t, 0);
  controller.abort();
  await rejected;
  await advance(t, 10_000);
  assert.equal(calls, 1);
});
