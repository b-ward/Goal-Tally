import type { SupabaseClient } from '@supabase/supabase-js';
import { GuestStore, guestStore } from './guestStore.ts';

const pending = new Map<string, Promise<void>>();

export function importGuestData(client: SupabaseClient, userId: string, store: GuestStore = guestStore): Promise<void> {
  const data = store.read();
  if (!data) return Promise.resolve();
  const key = `${data.id}:${userId}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const task = transfer().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;

  async function transfer() {
    if (!data) return;
    if (!data.transfer) {
      const { data: existingGoals, error } = await client.from('goals').select('position').eq('user_id', userId)
        .order('position', { ascending: false, nullsFirst: false }).limit(1);
      if (error) throw error;
      store.bindTransfer(data.id, userId, existingGoals.length === 0,
        existingGoals.length ? (existingGoals[0].position ?? 0) + 1 : 0);
    } else {
      store.bindTransfer(data.id, userId, data.transfer.applyPeriod);
    }
    const bound = store.read()!;
    // Keep stable IDs and ignore conflicts: retrying a partially completed transfer
    // cannot duplicate goals/tallies or overwrite edits made on another device.
    for (let offset = 0; offset < bound.goals.length; offset += 100) {
      const { error } = await client.from('goals').upsert(bound.goals.slice(offset, offset + 100).map((goal, index) => ({
        id: goal.id, user_id: userId, name: goal.name, color: goal.color, emoji: goal.emoji,
        position: bound.transfer!.positionOffset + (goal.position ?? offset + index),
        target: goal.target ?? null, created_at: goal.created_at,
      })), { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw error;
    }
    for (let offset = 0; offset < bound.tallies.length; offset += 100) {
      const { error } = await client.from('tallies').upsert(bound.tallies.slice(offset, offset + 100).map(tally => ({
        id: tally.id, goal_id: tally.goal_id, created_at: tally.created_at,
      })), { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw error;
    }
    if (bound.period && bound.transfer!.applyPeriod) {
      const { data: period, error: readError } = await client.rpc('get_goal_tracking_period', {}, { get: true });
      if (readError) throw readError;
      if (!period) {
        const { error } = await client.rpc('save_goal_tracking_period', {
          p_start: bound.period.start_date, p_end: bound.period.end_date,
        });
        if (error) throw error;
      }
    }
    // Retain the device copy on any failure, including an interrupted OAuth return.
    store.completeTransfer(bound.id, userId);
  }
}
