/** Covers the one-tab-per-file guard: the first request for a file id holds the lock, a second is refused, and a browser without Web Locks always holds it. */
import { describe, expect, it } from 'vitest';
import { acquireFileLock } from './tabLock';

function fakeLocks() {
  const held = new Set<string>();
  return {
    request: (async (name: string, _o: unknown, cb: (l: unknown) => unknown) => {
      if (held.has(name)) return cb(null);
      held.add(name);
      return cb({ name });
    }) as unknown as LockManager['request'],
  };
}

describe('acquireFileLock', () => {
  it('lets a second tab on the same file know it is not the editor', async () => {
    const locks = fakeLocks();
    expect(await acquireFileLock('1', locks)).toBe(true);
    expect(await acquireFileLock('1', locks)).toBe(false);
    expect(await acquireFileLock('2', locks)).toBe(true);
  });

  it('holds without Web Locks', async () => {
    expect(await acquireFileLock('1', undefined)).toBe(true);
  });
});
