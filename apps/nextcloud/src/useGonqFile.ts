/**
 * useGonqFile: the state machine behind the Nextcloud page for one file. Loads through the Host, uses the shared document session for editor text and original line endings and tracks the base version, saves only on `save()` (with the expected version), writes unsaved edits to the local draft store, guards page exit, and turns each
 * backend error or uncertain save into a `notice` with choices (conflict: overwrite / take the server's copy while keeping the draft / keep editing).
 * Unsaved text is never dropped: any failed save keeps the draft, and taking the server's copy re-offers the replaced text as a draft.
 */

import { t } from './l10n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDocument } from '@gonq/editor/document/useDocument';
import { normalizeEol } from '@gonq/editor/document/eol';
import type { Host } from './host/boundary';
import { usableVersion, type Notice } from './host/errors';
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
  saveUncertain: boolean;
  checkSave(): Promise<void>;
  savedAt: number | null;
  notice: Notice | null;
  draftOffer: Draft | null;
  /** The draft store refused the text (quota or blocked): the user is told, nothing else changes. */
  draftStoreFailed: boolean;
  /** Newest draft of the file even when the file itself could not be opened. */
  orphanDraft: Draft | null;
  onChange(text: string): void;
  save(): Promise<boolean>;
  hasUnsavedChanges(): boolean;
  discardChanges(): void;
  overwrite(): Promise<boolean>;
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
  const discarding = useRef(false);
  const replaceText = (next: string) => {
    discarding.current = false;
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
  const reconcilePending = useRef<(() => Promise<void>) | null>(null);
  const [saveUncertain, setSaveUncertain] = useState(false);
  const conflict = useRef<Notice | null>(null);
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
        discarding.current = false;
        setVersion(f.version);
        setSavedAt(null);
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
    if (!fileId || discarding.current) return;
    const { activeId: id, version: baseVersion, draftOffer: offered } = live.current;
    const tab = id === null ? null : peek(id);
    if (!tab) return;
    if (!tab.dirty && !reconcilePending.current && !conflict.current) {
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

  const hasUnsavedChanges = useCallback(() => {
    const id = live.current.activeId;
    return !discarding.current && (pending.current || !!reconcilePending.current || (id !== null && !!peek(id)?.dirty));
  }, [peek]);

  useEffect(() => {
    if (phase.name === 'ready' && (dirty || saveUncertain || saving)) {
      return lifecycle.warnOnLeave(hasUnsavedChanges, persist);
    }
  }, [phase.name, dirty, saveUncertain, saving, lifecycle, hasUnsavedChanges, persist]);

  const readSameFile = async () => {
    const latest = await files.read();
    if (latest.fileId !== file?.fileId || latest.path !== file.path) {
      throw errors.fileChanged();
    }
    if (!latest.permissions.read || !usableVersion(latest.version)) {
      throw errors.invalidResponse(t("Nextcloud returned an invalid file response."));
    }
    return latest;
  };

  const runSaveAction = async (action: () => Promise<void>) => {
    if (pending.current || blocked.current) return;
    pending.current = true;
    setSaving(true);
    try {
      await action();
    } catch (error) {
      const failure = report(error);
      if (failure.kind === 'conflict') conflict.current = failure;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const write = async (overwrite: boolean) => {
    const { activeId: id, canWrite: writable, locked: otherTab } = live.current;
    if (id === null || !peek(id)?.dirty || !writable || otherTab || reconcilePending.current) return false;
    if (conflict.current && !overwrite) {
      setNotice(conflict.current);
      return false;
    }
    let confirmed = false;
    await runSaveAction(async () => {
      const baseVersion = live.current.version;
      const before = overwrite ? await readSameFile() : null;
      if (before && !before.permissions.update) throw errors.readOnly();
      const expected = before?.version ?? baseVersion;
      const snapshot = peek(id);
      if (!snapshot?.dirty || live.current.locked) return;
      persist();
      setSavedAt(null);

      const acknowledge = (ackVersion: string) => {
        confirmed = true;
        conflict.current = null;
        saved(id, snapshot.meta, snapshot.text);
        live.current.version = ackVersion;
        setVersion(ackVersion);
        setSavedAt(Date.now());
        setNotice(null);
        if (!fileId) return;
        drafts.clear(fileId);
        const remaining = peek(id);
        if (remaining?.dirty) {
          setDraftStoreFailed(!drafts.save({
            fileId,
            baseVersion: ackVersion,
            text: remaining.text,
            savedAt: Date.now(),
          }));
        }
      };

      let ackVersion: string;
      try {
        const result = await files.save(snapshot.text, expected);
        if (!usableVersion(result?.version)) throw errors.invalidResponse(t("Nextcloud returned an invalid save acknowledgment."));
        ackVersion = result.version;
      } catch (error) {
        if (!errors.noticeFor(error).uncertain) throw error;

        reconcilePending.current = async () => {
          const latest = await readSameFile();
          setCanWrite(latest.permissions.update);
          reconcilePending.current = null;
          setSaveUncertain(false);
          if (latest.content === snapshot.text) {
            acknowledge(latest.version);
            return;
          }
          if (latest.version === baseVersion && latest.version === expected &&
              latest.content === (before?.content ?? snapshot.original)) {
            throw error;
          }
          const changed = errors.conflict(t('The server copy differs from the save attempt.'));
          conflict.current = errors.noticeFor(changed).notice;
          persist();
          throw changed;
        };
        setSaveUncertain(true);
        persist();
        await reconcilePending.current();
        return;
      }
      acknowledge(ackVersion);
    });
    return confirmed && !hasUnsavedChanges();
  };

  const takeServerCopy = async () => {
    if (activeId === null || pending.current || blocked.current || reconcilePending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      const latest = await readSameFile();
      const mine = peek(activeId)?.text;
      if (fileId) {
        if (mine !== undefined && mine !== latest.content) {
          const baseVersion = live.current.version;
          if (!drafts.save({ fileId, baseVersion, text: mine, savedAt: Date.now() })) {
            setDraftStoreFailed(true);
            return;
          }
        }
      }
      reloaded(activeId, { name: latest.name, path: latest.path, text: latest.content });
      setFile({ fileId: latest.fileId, name: latest.name, path: latest.path });
      live.current.version = latest.version;
      setVersion(latest.version);
      setCanWrite(latest.permissions.update);
      conflict.current = null;
      setSavedAt(null);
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
    hasUnsavedChanges,
    discardChanges: () => {
      discarding.current = true;
      reconcilePending.current = null;
      setSaveUncertain(false);
      conflict.current = null;
      if (fileId) drafts.clear(fileId, live.current.version);
      const id = live.current.activeId;
      const tab = id === null ? null : peek(id);
      if (id !== null && tab && file) {
        reloaded(id, { name: file.name, path: file.path, text: tab.original });
        setEditor.current(normalizeEol(tab.original));
      }
      setNotice(null);
    },
    canWrite: canWrite && !locked && !identityBlocked,
    identityBlocked,
    saving,
    saveUncertain,
    checkSave: async () => {
      if (reconcilePending.current) await runSaveAction(reconcilePending.current);
    },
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
      if (!draftOffer || !canWrite || locked || identityBlocked) return;
      if (draftOffer.baseVersion !== version) {
        const changed = errors.conflict(t('This draft was edited from an older server version.'));
        conflict.current = errors.noticeFor(changed).notice;
        setNotice(conflict.current);
        live.current.version = draftOffer.baseVersion;
        setVersion(draftOffer.baseVersion);
      }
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
