/**
 * One tab per file: useFileLock takes an exclusive Web Lock named after the file id for as long as the page lives, so a second tab on
 * the same file learns it is not the editor (`held` false) and can retry. Browsers without Web Locks always hold it.
 */
import { useCallback, useEffect, useState } from 'react';

type LockApi = Pick<LockManager, 'request'>;

/** Resolves true once the lock is ours (held until the page closes) and false when another tab holds it. */
export async function acquireFileLock(fileId: string, locks: LockApi | undefined = navigator.locks): Promise<boolean> {
  if (!locks) return true;
  return new Promise<boolean>((resolve) => {
    void locks
      .request(`gonq-nextcloud-file-${fileId}`, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock ? new Promise<void>(() => {}) : undefined;
      })
      .catch(() => resolve(true));
  });
}

export function useFileLock(fileId: string | null, acquire: (fileId: string) => Promise<boolean>): { held: boolean; retry: () => void } {
  const [held, setHeld] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!fileId) return;
    let live = true;
    void acquire(fileId).then((ok) => live && setHeld(ok));
    return () => {
      live = false;
    };
  }, [fileId, attempt, acquire]);
  return { held, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}
