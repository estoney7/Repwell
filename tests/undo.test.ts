import { describe, expect, it, vi } from 'vitest';
import { dismissUndo, offerUndo, runUndo, subscribeUndo } from '../src/lib/undo';

describe('undo offers', () => {
  it('runs the latest undo once and clears it', async () => {
    const seen: (string | null)[] = [];
    const off = subscribeUndo((o) => seen.push(o?.message ?? null));
    const a = vi.fn();
    const b = vi.fn();
    offerUndo('first', a);
    offerUndo('second', b);
    await runUndo();
    await runUndo();
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    expect(seen[seen.length - 1]).toBeNull();
    off();
  });
  it('expires on its own', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    let cur: unknown = 'x';
    const off = subscribeUndo((o) => (cur = o));
    offerUndo('gone', fn, 1000);
    expect(cur).not.toBeNull();
    vi.advanceTimersByTime(1100);
    expect(cur).toBeNull();
    dismissUndo();
    off();
    vi.useRealTimers();
  });
});
