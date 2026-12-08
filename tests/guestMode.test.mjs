import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { GuestStore } from '../src/lib/guestStore.ts';
import { importGuestData } from '../src/lib/importGuestData.ts';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
}

function setup() {
  const disk = memoryStorage();
  const store = new GuestStore(disk);
  store.start();
  const goal = store.saveGoal({ name: 'Read', color: 'blue', emoji: '📚', target: 100 });
  store.addTally(goal.id);
  store.addTally(goal.id);
  store.savePeriod({ start_date: '2026-01-01', end_date: '2026-12-31' });
  return { store, disk, goal };
}

function server({ existingGoals = [], existingPeriod = null, failTallyOnce = false, loseTallyResponse = false } = {}) {
  const goals = new Map(existingGoals.map(g => [g.id, g]));
  const tallies = new Map();
  const writes = [];
  let period = existingPeriod;
  let fail = failTallyOnce || loseTallyResponse;
  const client = createClient('https://example.supabase.co', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, options) => {
      const path = new URL(url).pathname.split('/').at(-1);
      const body = options.body ? JSON.parse(options.body) : null;
      const respond = (data, status = 200) => new Response(JSON.stringify(data), {
        status, headers: { 'Content-Type': 'application/json' },
      });
      if (options.method === 'GET' && path === 'goals') {
        const sorted = [...goals.values()].sort((a, b) => b.position - a.position);
        return respond(sorted.slice(0, 1));
      }
      if (path === 'get_goal_tracking_period') return respond(period);
      if (path === 'save_goal_tracking_period') {
        writes.push({ path, body });
        period = { start_date: body.p_start, end_date: body.p_end };
        return respond(null);
      }
      assert.equal(options.method, 'POST');
      assert.match(new Headers(options.headers).get('prefer'), /resolution=ignore-duplicates/);
      writes.push({ path, body });
      if (path === 'tallies' && fail && !loseTallyResponse) {
        fail = false;
        return respond({ message: 'Connection interrupted' }, 503);
      }
      const table = path === 'goals' ? goals : tallies;
      for (const row of body) if (!table.has(row.id)) table.set(row.id, row);
      if (path === 'tallies' && fail && loseTallyResponse) {
        fail = false;
        return respond({ message: 'Response lost after commit' }, 503);
      }
      return respond(null);
    } },
  });
  return { client, goals, tallies, writes, getPeriod: () => period };
}

test('guest goals, tallies, settings, edits, and order survive reload and leaving guest mode', () => {
  const { store, disk, goal } = setup();
  const second = store.saveGoal({ name: 'Walk', color: 'green', emoji: '🚶', target: null });
  store.reorder([second.id, goal.id]);
  store.saveGoal({ name: 'Read books', color: 'purple', emoji: '📚', target: 50 }, goal.id);
  store.removeTally(goal.id);
  store.pause();
  const resumed = new GuestStore(disk);
  assert.equal(resumed.read().active, false);
  resumed.start();
  assert.deepEqual(resumed.goals().map(g => g.id), [second.id, goal.id]);
  assert.equal(resumed.goals()[1].name, 'Read books');
  assert.equal(resumed.goals()[1].target, 50);
  assert.equal(resumed.history(goal.id).length, 1);
  assert.deepEqual(resumed.read().period, { start_date: '2026-01-01', end_date: '2026-12-31' });
  resumed.deleteGoal(goal.id);
  assert.equal(resumed.history(goal.id).length, 0);
  assert.equal(resumed.goals().length, 1);
});

test('new account receives guest goal IDs, tally timestamps, targets and tracking dates', async () => {
  const { store, goal } = setup();
  const snapshot = store.read();
  const remote = server();
  await importGuestData(remote.client, 'user-a', store);
  assert.equal(remote.goals.get(goal.id).user_id, 'user-a');
  assert.equal(remote.goals.get(goal.id).target, 100);
  assert.equal(remote.goals.get(goal.id).created_at, goal.created_at);
  assert.deepEqual([...remote.tallies.values()], snapshot.tallies);
  assert.deepEqual(remote.getPeriod(), snapshot.period);
  assert.equal(store.read(), null);
});

test('existing account keeps its goals and period; guest goals are appended', async () => {
  const { store, goal } = setup();
  const existing = { id: 'existing', name: 'Existing goal', position: 7, user_id: 'user-a' };
  const period = { start_date: '2026-06-01', end_date: '2027-05-31' };
  const remote = server({ existingGoals: [existing], existingPeriod: period });
  await importGuestData(remote.client, 'user-a', store);
  assert.deepEqual(remote.goals.get('existing'), existing);
  assert.equal(remote.goals.get(goal.id).position, 8);
  assert.deepEqual(remote.getPeriod(), period);
  assert.equal(remote.writes.some(w => w.path === 'save_goal_tracking_period'), false);
});

for (const loseResponse of [false, true]) {
  test(`interrupted transfer retains device data and retries without duplicates (response lost: ${loseResponse})`, async () => {
    const { store } = setup();
    const remote = server({ failTallyOnce: !loseResponse, loseTallyResponse: loseResponse });
    await assert.rejects(importGuestData(remote.client, 'user-a', store));
    assert.ok(store.read());
    assert.equal(store.read().transfer.userId, 'user-a');
    assert.throws(() => store.addTally(store.goals()[0].id), /Finish saving/);
    await importGuestData(remote.client, 'user-a', store);
    assert.equal(remote.goals.size, 1);
    assert.equal(remote.tallies.size, 2);
    assert.equal(remote.goals.values().next().value.position, 0);
    assert.deepEqual(remote.getPeriod(), { start_date: '2026-01-01', end_date: '2026-12-31' });
    assert.equal(store.read(), null);
  });
}

test('partial transfer cannot be resumed into a different account', async () => {
  const { store } = setup();
  const remote = server({ failTallyOnce: true });
  await assert.rejects(importGuestData(remote.client, 'user-a', store));
  const count = remote.writes.length;
  await assert.rejects(importGuestData(remote.client, 'user-b', store), /another account/);
  assert.equal(remote.writes.length, count);
  assert.ok(store.read());
});

test('concurrent import calls share one transfer', async () => {
  const { store } = setup();
  const remote = server();
  const first = importGuestData(remote.client, 'user-a', store);
  const second = importGuestData(remote.client, 'user-a', store);
  assert.equal(first, second);
  await Promise.all([first, second]);
  assert.equal(remote.writes.filter(w => w.path === 'goals').length, 1);
  assert.equal(remote.writes.filter(w => w.path === 'tallies').length, 1);
});

test('storage failure does not report a successful guest write', () => {
  const disk = memoryStorage();
  const store = new GuestStore({ ...disk, setItem: () => { throw new Error('Storage full'); } });
  assert.throws(() => store.start(), /Storage full/);
  assert.equal(store.read(), null);
});

test('transfer batches large tally histories without dropping entries', async () => {
  const { store, goal } = setup();
  for (let i = 0; i < 205; i++) store.addTally(goal.id);
  const remote = server();
  await importGuestData(remote.client, 'user-a', store);
  assert.equal(remote.tallies.size, 207);
  assert.deepEqual(remote.writes.filter(w => w.path === 'tallies').map(w => w.body.length), [100, 100, 7]);
});

test('a configured account period is kept even when the account has no goals', async () => {
  const { store } = setup();
  const period = { start_date: '2026-07-01', end_date: '2027-06-30' };
  const remote = server({ existingPeriod: period });
  await importGuestData(remote.client, 'user-a', store);
  assert.deepEqual(remote.getPeriod(), period);
});

test('an account with goals keeps its default period when no explicit period is saved', async () => {
  const { store } = setup();
  const remote = server({ existingGoals: [{ id: 'existing', position: 0 }] });
  await importGuestData(remote.client, 'user-a', store);
  assert.equal(remote.getPeriod(), null);
});

test('signing in without guest data performs no transfer requests', async () => {
  const remote = server();
  await importGuestData(remote.client, 'user-a', new GuestStore(memoryStorage()));
  assert.equal(remote.writes.length, 0);
});

test('failure to remove the device copy can be retried without duplicating data', async () => {
  const { store, disk } = setup();
  let fail = true;
  const retained = new GuestStore({ ...disk, removeItem: key => {
    if (fail) { fail = false; throw new Error('Storage unavailable'); }
    disk.removeItem(key);
  } });
  const remote = server();
  await assert.rejects(importGuestData(remote.client, 'user-a', retained));
  assert.ok(store.read());
  await importGuestData(remote.client, 'user-a', retained);
  assert.equal(remote.goals.size, 1);
  assert.equal(remote.tallies.size, 2);
  assert.equal(store.read(), null);
});
