import { describe, expect, it } from 'vitest';
import { lock, unlock, WrongCode } from '../src/lib/unlock';

describe('locked programs', () => {
  it('round trips with the code, ignoring case, spaces and dashes', async () => {
    const f = await lock('Test', '{"hello":"world"}', 'Iron-Maple 42', 1000);
    expect(f.data).not.toContain('hello');
    expect(await unlock(f, 'iron maple42')).toBe('{"hello":"world"}');
  });
  it('rejects a wrong code', async () => {
    const f = await lock('Test', 'x', 'right code', 1000);
    await expect(unlock(f, 'wrong code')).rejects.toBeInstanceOf(WrongCode);
  });
});
