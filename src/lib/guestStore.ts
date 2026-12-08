import type { Goal, GoalWithCount, Tally, TrackingPeriod } from '../types.ts';

const STORAGE_KEY = 'goal-tally-guest-v1';

export interface GuestData {
  version: 1;
  id: string;
  active: boolean;
  goals: Goal[];
  tallies: Tally[];
  period: TrackingPeriod | null;
  transfer: { userId: string; applyPeriod: boolean; positionOffset: number } | null;
}

type GuestStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export class GuestStore {
  private storage?: GuestStorage;

  constructor(storage?: GuestStorage) { this.storage = storage; }

  private get disk(): GuestStorage {
    return this.storage ?? window.localStorage;
  }

  read(): GuestData | null {
    const value = this.disk.getItem(STORAGE_KEY);
    if (!value) return null;
    const data = JSON.parse(value) as GuestData;
    if (data.version !== 1 || typeof data.id !== 'string' || !Array.isArray(data.goals)
      || !Array.isArray(data.tallies) || typeof data.active !== 'boolean'
      || data.goals.some(g => typeof g.id !== 'string' || typeof g.name !== 'string')
      || data.tallies.some(t => typeof t.id !== 'string' || typeof t.goal_id !== 'string')) {
      throw new Error('Your saved guest data could not be read. It has been kept on this device.');
    }
    return data;
  }

  private write(data: GuestData) {
    // Persist before reporting success so storage failures never look like saved changes.
    this.disk.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  start() {
    const data = this.read() ?? {
      version: 1 as const, id: crypto.randomUUID(), active: true,
      goals: [], tallies: [], period: null, transfer: null,
    };
    if (data.transfer) throw new Error('Sign in to finish saving your guest goals before continuing.');
    this.write({ ...data, active: true });
  }

  pause() {
    const data = this.read();
    if (data) this.write({ ...data, active: false });
  }

  private change(update: (data: GuestData) => void) {
    const data = this.read();
    if (!data) throw new Error('Start guest mode first.');
    if (data.transfer) throw new Error('Finish saving your guest goals before editing them.');
    update(data);
    this.write(data);
  }

  goals(): GoalWithCount[] {
    const data = this.read();
    return (data?.goals ?? []).map(g => ({
      ...g, count: data!.tallies.filter(t => t.goal_id === g.id).length,
    })).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }

  saveGoal(fields: Pick<Goal, 'name' | 'color' | 'emoji' | 'target'>, id?: string): GoalWithCount {
    let saved!: GoalWithCount;
    this.change(data => {
      if (id) {
        const goal = data.goals.find(g => g.id === id);
        if (!goal) throw new Error('This goal no longer exists.');
        Object.assign(goal, fields);
        saved = { ...goal, count: data.tallies.filter(t => t.goal_id === id).length };
      } else {
        const goal = {
          ...fields, id: crypto.randomUUID(), created_at: new Date().toISOString(),
          position: Math.max(-1, ...data.goals.map(g => g.position ?? 0)) + 1,
        };
        data.goals.push(goal);
        saved = { ...goal, count: 0 };
      }
    });
    return saved;
  }

  deleteGoal(id: string) {
    this.change(data => {
      data.goals = data.goals.filter(g => g.id !== id);
      data.tallies = data.tallies.filter(t => t.goal_id !== id);
    });
  }

  addTally(goalId: string) {
    this.change(data => {
      if (!data.goals.some(g => g.id === goalId)) throw new Error('This goal no longer exists.');
      data.tallies.push({ id: crypto.randomUUID(), goal_id: goalId, created_at: new Date().toISOString() });
    });
  }

  history(goalId: string): Tally[] {
    return (this.read()?.tallies ?? []).filter(t => t.goal_id === goalId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  }

  removeTally(goalId: string) {
    const latest = this.history(goalId)[0];
    if (latest) this.change(data => { data.tallies = data.tallies.filter(t => t.id !== latest.id); });
  }

  reorder(ids: string[]) {
    this.change(data => {
      if (ids.length !== data.goals.length || new Set(ids).size !== ids.length
        || ids.some(id => !data.goals.some(g => g.id === id))) throw new Error('Refresh your goals before reordering.');
      data.goals.forEach(g => { g.position = ids.indexOf(g.id); });
    });
  }

  savePeriod(period: TrackingPeriod) {
    if (!period.start_date || !period.end_date || period.end_date < period.start_date) {
      throw new Error('Choose a valid tracking period.');
    }
    this.change(data => { data.period = period; });
  }

  bindTransfer(id: string, userId: string, applyPeriod: boolean, positionOffset = 0) {
    const data = this.read();
    if (!data || data.id !== id) throw new Error('Your guest session changed. Please try again.');
    if (data.transfer && data.transfer.userId !== userId) {
      throw new Error('These guest goals are being saved to another account. Sign in with that account to finish.');
    }
    if (!data.transfer) this.write({ ...data, transfer: { userId, applyPeriod, positionOffset } });
  }

  completeTransfer(id: string, userId: string) {
    const data = this.read();
    if (data?.id !== id || data.transfer?.userId !== userId) throw new Error('Your guest session changed.');
    this.disk.removeItem(STORAGE_KEY);
  }
}

export const guestStore = new GuestStore();
