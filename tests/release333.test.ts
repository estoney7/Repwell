import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { activeWorkout, finishedWorkouts, runningWorkout } from '../src/lib/workouts';
import type { Workout } from '../src/lib/types';

const w = (id: string, startedAt: string, endedAt: string | null): Workout => ({ id, name: id, templateId: null, gymId: null, startedAt, endedAt, notes: '', entries: [], updatedAt: startedAt });

describe('faster opening (3.3.3)', () => {
  beforeEach(() => db.workouts.clear());

  it('finds no open workout when all are finished, or there are none', async () => {
    expect(await activeWorkout()).toBeUndefined();
    await db.workouts.bulkPut([w('a', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z'), w('b', '2026-12-02T10:00:00Z', '2026-12-02T11:00:00Z')]);
    expect(await runningWorkout()).toBeUndefined();
    expect(await activeWorkout()).toBeUndefined();
  });

  it('always finds an open workout, also an older one, until it is finished', async () => {
    await db.workouts.bulkPut([w('open', '2026-12-01T10:00:00Z', null), w('b', '2026-12-02T10:00:00Z', '2026-12-02T11:00:00Z')]);
    expect((await runningWorkout())?.id).toBe('open');
    expect((await activeWorkout())?.id).toBe('open');
    // Saved without the field at all: still open.
    const { endedAt: _, ...bare } = w('bare', '2026-12-03T10:00:00Z', null);
    await db.workouts.put(bare as Workout);
    expect((await activeWorkout())?.id).toBe('bare');
    await db.workouts.bulkDelete(['bare']);
    await db.workouts.update('open', { endedAt: '2026-12-01T11:00:00Z' });
    expect(await activeWorkout()).toBeUndefined();
  });

  it('lists finished workouts in the same order as reading the index backwards, ties included', async () => {
    const same = '2026-12-05T10:00:00Z';
    await db.workouts.bulkPut([w('b', same, same), w('a', same, same), w('new', '2026-12-06T10:00:00Z', same), w('old', '2025-01-01T10:00:00Z', same), w('open', '2026-12-07T10:00:00Z', null)]);
    const before = (await db.workouts.orderBy('startedAt').reverse().toArray()).filter((x) => x.endedAt != null).map((x) => x.id);
    expect((await finishedWorkouts()).map((x) => x.id)).toEqual(before);
  });
});
