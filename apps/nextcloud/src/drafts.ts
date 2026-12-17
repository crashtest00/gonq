/**
 * Local draft store for unsaved edits: one localStorage entry per user, file id and base version (the version the text was edited from).
 * saveDraft/loadDrafts/clearDrafts never throw (a full or blocked store returns false), so a failing store cannot lose the open document.
 */
export interface Draft {
  fileId: string;
  baseVersion: string;
  text: string;
  savedAt: number;
}

const PREFIX = 'gonq.nc.draft';
const key = (userId: string, fileId: string, baseVersion: string) => `${PREFIX}|${userId}|${fileId}|${baseVersion}`;
const filePrefix = (userId: string, fileId: string) => `${PREFIX}|${userId}|${fileId}|`;

/** Stores the draft; false when the browser refused (quota, private mode). */
export function saveDraft(userId: string, draft: Draft): boolean {
  try {
    localStorage.setItem(key(userId, draft.fileId, draft.baseVersion), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/** Every draft of the file, newest first. */
export function loadDrafts(userId: string, fileId: string): Draft[] {
  const found: Draft[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(filePrefix(userId, fileId))) continue;
      const d = JSON.parse(localStorage.getItem(k) ?? 'null') as Draft | null;
      if (d && typeof d.text === 'string' && typeof d.baseVersion === 'string') found.push(d);
    }
  } catch {
    /* unreadable store: no drafts */
  }
  return found.sort((a, b) => b.savedAt - a.savedAt);
}

/** Removes the file's drafts: only the one at `baseVersion`, or all of them. */
export function clearDrafts(userId: string, fileId: string, baseVersion?: string): void {
  try {
    if (baseVersion !== undefined) return localStorage.removeItem(key(userId, fileId, baseVersion));
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(filePrefix(userId, fileId))) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* nothing to clear */
  }
}
