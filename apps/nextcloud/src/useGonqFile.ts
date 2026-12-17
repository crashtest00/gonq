/**
 * useGonqFile: the state machine behind the Nextcloud page for one file. Loads it through the Api, tracks the base text/version and the
 * editor's text, saves only on `save()` (with the expected version), writes every unsaved edit to the local draft store, and turns each
 * backend error into a `notice` with choices (conflict: overwrite / take the server's copy while keeping the draft / keep editing).
 * Unsaved text is never dropped: any failed save keeps the draft, and taking the server's copy re-offers the replaced text as a draft.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type Api, type RemoteFile } from './api';
import { clearDrafts, loadDrafts, saveDraft, type Draft } from './drafts';

export type Notice =
  | { kind: 'conflict'; message: string }
  | { kind: 'permission' | 'gone' | 'identity' | 'signed-out' | 'failed'; message: string };

export type Phase = { name: 'loading' } | { name: 'ready' } | { name: 'failed'; error: ApiError };

export interface GonqFile {
  phase: Phase;
  file: Pick<RemoteFile, 'fileId' | 'name' | 'path'> | null;
  /** The text the editor starts with (the saved text); later changes arrive through `setEditorText`. */
  initialText: string;
  text: string;
  dirty: boolean;
  canWrite: boolean;
  saving: boolean;
  savedAt: number | null;
  notice: Notice | null;
  draftOffer: Draft | null;
  /** The draft store refused the text (quota or blocked): the user is told, nothing else changes. */
  draftStoreFailed: boolean;
  /** Newest draft of the file even when the file itself could not be opened. */
  orphanDraft: Draft | null;
  onChange(text: string): void;
  save(): Promise<void>;
  overwrite(): Promise<void>;
  takeServerCopy(): Promise<void>;
  dismissNotice(): void;
  restoreDraft(): void;
  discardDraft(): void;
  reload(): void;
}

interface Options {
  api: Api;
  userId: string;
  fileId: string | null;
  /** Puts text into the mounted editor (EditorHandle.replaceText). */
  setEditorText(text: string): void;
  /** Another tab owns the file: Save is refused here. */
  locked: boolean;
}

const DRAFT_DELAY_MS = 300;

function noticeFor(e: unknown): { notice: Notice; canWrite?: false; blocked?: true } {
  const message = e instanceof Error ? e.message : String(e);
  const kind = e instanceof ApiError ? e.kind : 'server';
  switch (kind) {
    case 'conflict':
      return { notice: { kind: 'conflict', message } };
    case 'permission':
      return { notice: { kind: 'permission', message }, canWrite: false };
    case 'not-found':
      return { notice: { kind: 'gone', message }, canWrite: false };
    case 'identity-changed':
      return { notice: { kind: 'identity', message }, canWrite: false, blocked: true };
    case 'unauthenticated':
      return { notice: { kind: 'signed-out', message } };
    default:
      return { notice: { kind: 'failed', message } };
  }
}

export function useGonqFile({ api, userId, fileId, setEditorText, locked }: Options): GonqFile {
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });
  const [file, setFile] = useState<GonqFile['file']>(null);
  const [initialText, setInitialText] = useState('');
  const [text, setText] = useState('');
  const [base, setBase] = useState({ text: '', version: '' });
  const [canWrite, setCanWrite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [draftOffer, setDraftOffer] = useState<Draft | null>(null);
  const [draftStoreFailed, setDraftStoreFailed] = useState(false);
  const [orphanDraft, setOrphanDraft] = useState<Draft | null>(null);
  const [attempt, setAttempt] = useState(0);
  const blocked = useRef(false);
  const live = useRef({ text, base, canWrite, saving, locked, draftOffer });
  live.current = { text, base, canWrite, saving, locked, draftOffer };
  const setEditor = useRef(setEditorText);
  setEditor.current = setEditorText;

  // Load (and reload).
  useEffect(() => {
    if (!fileId) {
      setPhase({ name: 'failed', error: new ApiError('not-found', 'No file was chosen. Use Open in Gonq from the Files app.') });
      return;
    }
    let current = true;
    setPhase({ name: 'loading' });
    api.read().then(
      (f) => {
        if (!current) return;
        setFile({ fileId: f.fileId, name: f.name, path: f.path });
        setInitialText(f.content);
        setText(f.content);
        setBase({ text: f.content, version: f.version });
        setCanWrite(f.permissions.update);
        setNotice(null);
        const drafts = loadDrafts(userId, fileId).filter((d) => d.text !== f.content);
        setDraftOffer(drafts[0] ?? null);
        setPhase({ name: 'ready' });
      },
      (e) => {
        if (!current) return;
        setOrphanDraft(loadDrafts(userId, fileId)[0] ?? null);
        setPhase({ name: 'failed', error: e instanceof ApiError ? e : new ApiError('server', String(e)) });
      },
    );
    return () => {
      current = false;
    };
  }, [api, userId, fileId, attempt]);

  // Persist the unsaved text (debounced) and flush when the page is hidden or closed; remove the draft when the text matches the file.
  const persist = useCallback(() => {
    if (!fileId) return;
    const { text: t, base: b, draftOffer: offered } = live.current;
    // Text back at the saved text clears its draft, but not the one still on offer under the same version.
    if (t === b.text) return offered?.baseVersion === b.version ? undefined : clearDrafts(userId, fileId, b.version);
    setDraftStoreFailed(!saveDraft(userId, { fileId, baseVersion: b.version, text: t, savedAt: Date.now() }));
  }, [userId, fileId]);
  useEffect(() => {
    if (phase.name !== 'ready') return;
    const t = setTimeout(persist, DRAFT_DELAY_MS);
    return () => clearTimeout(t);
  }, [text, base, phase.name, persist]);
  useEffect(() => {
    const flush = () => document.visibilityState !== 'visible' && phase.name === 'ready' && persist();
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [persist, phase.name]);

  const write = useCallback(
    async (expected: string) => {
      const sent = live.current.text;
      setSaving(true);
      persist(); // the draft is on disk before the request, so a crash mid-save loses nothing
      try {
        const { version } = await api.save(sent, expected);
        setBase({ text: sent, version });
        setSavedAt(Date.now());
        setNotice(null);
        if (fileId) clearDrafts(userId, fileId);
      } catch (e) {
        const n = noticeFor(e);
        setNotice(n.notice);
        if (n.canWrite === false) setCanWrite(false);
        if (n.blocked) blocked.current = true;
      } finally {
        setSaving(false);
      }
    },
    [api, fileId, userId, persist],
  );

  const save = useCallback(async () => {
    const l = live.current;
    if (!l.canWrite || l.saving || l.locked || blocked.current || l.text === l.base.text) return;
    await write(l.base.version);
  }, [write]);

  const overwrite = useCallback(async () => {
    if (live.current.saving || blocked.current) return;
    setSaving(true);
    try {
      const latest = await api.read();
      if (!latest.permissions.update) throw new ApiError('permission', 'You have read-only access to this file now.');
      setBase((b) => ({ ...b, version: latest.version }));
      live.current.base = { ...live.current.base, version: latest.version };
    } catch (e) {
      const n = noticeFor(e);
      setNotice(n.notice);
      if (n.canWrite === false) setCanWrite(false);
      if (n.blocked) blocked.current = true;
      setSaving(false);
      return;
    }
    setSaving(false);
    await write(live.current.base.version);
  }, [api, write]);

  const takeServerCopy = useCallback(async () => {
    try {
      const latest = await api.read();
      const mine = live.current.text;
      if (fileId && mine !== latest.content) saveDraft(userId, { fileId, baseVersion: latest.version, text: mine, savedAt: Date.now() });
      if (fileId) clearDrafts(userId, fileId, live.current.base.version);
      setBase({ text: latest.content, version: latest.version });
      setText(latest.content);
      setCanWrite(latest.permissions.update);
      setEditor.current(latest.content);
      setNotice(null);
      setDraftOffer(fileId ? (loadDrafts(userId, fileId)[0] ?? null) : null);
    } catch (e) {
      const n = noticeFor(e);
      setNotice(n.notice);
      if (n.canWrite === false) setCanWrite(false);
      if (n.blocked) blocked.current = true;
    }
  }, [api, fileId, userId]);

  return {
    phase,
    file,
    initialText,
    text,
    dirty: text !== base.text,
    canWrite: canWrite && !locked,
    saving,
    savedAt,
    notice,
    draftOffer,
    draftStoreFailed,
    orphanDraft,
    onChange: setText,
    save,
    overwrite,
    takeServerCopy,
    dismissNotice: () => setNotice(null),
    restoreDraft: () => {
      if (!draftOffer) return;
      if (fileId) clearDrafts(userId, fileId, draftOffer.baseVersion); // rewritten under the current version by the next persist
      setEditor.current(draftOffer.text);
      setText(draftOffer.text);
      setDraftOffer(null);
    },
    discardDraft: () => {
      if (fileId && draftOffer) clearDrafts(userId, fileId, draftOffer.baseVersion);
      setDraftOffer(null);
    },
    reload: () => setAttempt((n) => n + 1),
  };
}
