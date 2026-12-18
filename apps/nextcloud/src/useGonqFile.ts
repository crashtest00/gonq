/**
 * useGonqFile: the state machine behind the Nextcloud page for one file. Loads through the Host, uses the shared document session for editor text and original line endings and tracks the base version, saves only on `save()` (with the expected version), writes every unsaved edit to the local draft store, and turns each
 * backend error into a `notice` with choices (conflict: overwrite / take the server's copy while keeping the draft / keep editing).
 * Unsaved text is never dropped: any failed save keeps the draft, and taking the server's copy re-offers the replaced text as a draft.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDocument } from '@gonq/editor/document/useDocument';
import { normalizeEol } from '@gonq/editor/document/eol';
import type { Host } from './host/boundary';
import type { Notice } from './host/errors';
import type { Draft } from './drafts';

export type { Notice };

export type Phase = { name: 'loading' } | { name: 'ready' } | { name: 'failed'; notice: Notice };

export interface GonqFile {
  phase: Phase;
  file: { fileId: string; name: string; path: string } | null;
  /** The text the editor starts with (the saved text); later changes arrive through `setEditorText`. */
  initialText: string;
  text: string;
  /** Returns the text with the file line endings restored for download. */
  fileText(): string;
  dirty: boolean;
  canWrite: boolean;
  identityBlocked: boolean;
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
  host: Host;
  fileId: string | null;
  /** Puts text into the mounted editor (EditorHandle.replaceText). */
  setEditorText(text: string): void;
  /** Another tab owns the file: Save is refused here. */
  locked: boolean;
}

const DRAFT_DELAY_MS = 300;

export function useGonqFile({ host, fileId, setEditorText, locked }: Options): GonqFile {
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });
  const [file, setFile] = useState<GonqFile['file']>(null);
  const [initialText, setInitialText] = useState('');
  const { files, lifecycle, errors } = host;
  const { drafts } = lifecycle;
  const { open, reloaded, saved, peek, peekTabs, edited, activeId, text, dirty } = useDocument();
  const [version, setVersion] = useState('');
  const [identityBlocked, setIdentityBlocked] = useState(false);
  const replaceText = (next: string) => {
    if (activeId !== null) edited(activeId, { text: normalizeEol(next), canUndo: false, canRedo: false });
  };
  const [canWrite, setCanWrite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [draftOffer, setDraftOffer] = useState<Draft | null>(null);
  const [draftStoreFailed, setDraftStoreFailed] = useState(false);
  const [orphanDraft, setOrphanDraft] = useState<Draft | null>(null);
  const [attempt, setAttempt] = useState(0);
  const blocked = useRef(false);
  const pending = useRef(false);
  const live = useRef({ activeId, version, canWrite, locked, draftOffer });
  live.current = { activeId, version, canWrite, locked, draftOffer };
  const report = useCallback((error: unknown) => {
    const result = errors.noticeFor(error);
    setNotice(result.notice);
    if (result.canWrite === false) setCanWrite(false);
    if (result.blocked) {
      blocked.current = true;
      setIdentityBlocked(true);
    }
    return result.notice;
  }, [errors]);
  const setEditor = useRef(setEditorText);
  setEditor.current = setEditorText;

  // Load (and reload).
  useEffect(() => {
    if (!fileId) {
      setPhase({ name: 'failed', notice: errors.noFileChosen() });
      return;
    }
    let current = true;
    setPhase({ name: 'loading' });
    setCanWrite(false);
    files.read().then(
      (f) => {
        if (!current) return;
        setFile({ fileId: f.fileId, name: f.name, path: f.path });
        const editorText = normalizeEol(f.content);
        setInitialText(editorText);
        const opened = { name: f.name, path: f.path, text: f.content };
        const id = peekTabs()[0]?.id;
        if (id === undefined) open(opened);
        else reloaded(id, opened);
        setVersion(f.version);
        setCanWrite(f.permissions.update);
        setNotice(null);
        const recovered = drafts.load(fileId).filter((d) => normalizeEol(d.text) !== editorText);
        setDraftOffer(recovered[0] ?? null);
        setPhase({ name: 'ready' });
      },
      (e) => {
        if (!current) return;
        setOrphanDraft(drafts.load(fileId)[0] ?? null);
        setPhase({ name: 'failed', notice: report(e) });
      },
    );
    return () => {
      current = false;
    };
  }, [files, errors, drafts, fileId, attempt, open, reloaded, peekTabs, report]);

  // Persist the unsaved text (debounced) and flush when the page is hidden or closed; remove the draft when the text matches the file.
  const persist = useCallback(() => {
    if (!fileId) return;
    const { activeId: id, version: baseVersion, draftOffer: offered } = live.current;
    const tab = id === null ? null : peek(id);
    if (!tab) return;
    if (!tab.dirty) {
      if (offered?.baseVersion !== baseVersion) drafts.clear(fileId, baseVersion);
      return;
    }
    setDraftStoreFailed(!drafts.save({ fileId, baseVersion, text: tab.text, savedAt: Date.now() }));
  }, [drafts, fileId, peek]);
  useEffect(() => {
    if (phase.name !== 'ready') return;
    const timer = setTimeout(persist, DRAFT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, version, phase.name, persist]);
  useEffect(() => {
    if (phase.name === 'ready') return lifecycle.onPageHidden(persist);
  }, [lifecycle, persist, phase.name]);

  const write = async (overwrite: boolean) => {
    const { activeId: id, canWrite: writable, locked: otherTab } = live.current;
    const tab = id === null ? null : peek(id);
    if (id === null || !tab?.dirty || !writable || otherTab || blocked.current || pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      let expected = live.current.version;
      if (overwrite) {
        const latest = await files.read();
        if (!latest.permissions.update) throw errors.readOnly();
        expected = latest.version;
      }
      const snapshot = peek(id);
      if (!snapshot?.dirty || live.current.locked) return;
      persist();
      const result = await files.save(snapshot.text, expected);
      saved(id, snapshot.meta, snapshot.text);
      setVersion(result.version);
      setSavedAt(Date.now());
      setNotice(null);
      if (fileId) {
        drafts.clear(fileId);
        const remaining = peek(id);
        if (remaining?.dirty) {
          setDraftStoreFailed(!drafts.save({
            fileId,
            baseVersion: result.version,
            text: remaining.text,
            savedAt: Date.now(),
          }));
        }
      }
    } catch (error) {
      report(error);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const takeServerCopy = async () => {
    if (activeId === null || pending.current || blocked.current) return;
    pending.current = true;
    setSaving(true);
    try {
      const latest = await files.read();
      const mine = peek(activeId)?.text;
      if (fileId) {
        if (live.current.version !== latest.version) drafts.clear(fileId, live.current.version);
        if (mine !== undefined && normalizeEol(mine) !== normalizeEol(latest.content)) {
          drafts.save({ fileId, baseVersion: latest.version, text: mine, savedAt: Date.now() });
        }
      }
      reloaded(activeId, { name: latest.name, path: latest.path, text: latest.content });
      setFile({ fileId: latest.fileId, name: latest.name, path: latest.path });
      setVersion(latest.version);
      setCanWrite(latest.permissions.update);
      setEditor.current(normalizeEol(latest.content));
      setNotice(null);
      setDraftOffer(fileId ? (drafts.load(fileId)[0] ?? null) : null);
    } catch (error) {
      report(error);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return {
    phase,
    file,
    initialText,
    text,
    fileText: () => activeId === null ? '' : (peek(activeId)?.text ?? ''),
    dirty,
    canWrite: canWrite && !locked && !identityBlocked,
    identityBlocked,
    saving,
    savedAt,
    notice,
    draftOffer,
    draftStoreFailed,
    orphanDraft,
    onChange: replaceText,
    save: () => write(false),
    overwrite: () => write(true),
    takeServerCopy,
    dismissNotice: () => setNotice(null),
    restoreDraft: () => {
      if (!draftOffer) return;
      if (fileId) drafts.clear(fileId, draftOffer.baseVersion); // rewritten under the current version by the next persist
      setEditor.current(normalizeEol(draftOffer.text));
      replaceText(draftOffer.text);
      setDraftOffer(null);
    },
    discardDraft: () => {
      if (fileId && draftOffer) drafts.clear(fileId, draftOffer.baseVersion);
      setDraftOffer(null);
    },
    reload: () => setAttempt((n) => n + 1),
  };
}
