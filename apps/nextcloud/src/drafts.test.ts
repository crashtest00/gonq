/** Covers the local draft store: keyed by user, file id and base version, newest first, cleared one version or all, and never throwing when storage refuses. */
import { describe, expect, it, vi } from 'vitest';
import { clearDrafts, loadDrafts, saveDraft } from './drafts';

const d = (fileId: string, baseVersion: string, text: string, savedAt: number) => ({ fileId, baseVersion, text, savedAt });

describe('drafts', () => {
  it('keeps one draft per file and base version, newest first', () => {
    saveDraft('ann', d('1', 'v1', 'a', 10));
    saveDraft('ann', d('1', 'v2', 'b', 20));
    saveDraft('ann', d('1', 'v2', 'b2', 30));
    saveDraft('ann', d('2', 'v1', 'other', 40));
    expect(loadDrafts('ann', '1').map((x) => x.text)).toEqual(['b2', 'a']);
  });

  it('separates users', () => {
    saveDraft('ann', d('1', 'v1', 'a', 10));
    expect(loadDrafts('bo', '1')).toEqual([]);
  });

  it('clears one version or all', () => {
    saveDraft('ann', d('1', 'v1', 'a', 10));
    saveDraft('ann', d('1', 'v2', 'b', 20));
    clearDrafts('ann', '1', 'v1');
    expect(loadDrafts('ann', '1')).toHaveLength(1);
    clearDrafts('ann', '1');
    expect(loadDrafts('ann', '1')).toEqual([]);
  });

  it('reports a refused write instead of throwing', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(saveDraft('ann', d('1', 'v1', 'a', 10))).toBe(false);
    spy.mockRestore();
  });
});
