/** Nextcloud document page with guarded navigation, Save, draft recovery, editing controls, Markdown media, a shared outline and embedded thread editing. */
import { useEditorAccessibility } from './editorAccessibility';
import { localDate, t } from './l10n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MarkdownEditor, type EditorHandle, type ThreadRef } from '@gonq/editor/editor/MarkdownEditor';
import type { TableTarget } from '@gonq/editor/editor/tables';
import { appendToThread, deleteThread, editThreadMessage, parseCommentMarkers, parseCommentThreads, setThreadStatus } from '@gonq/editor/comment-threads';
import { isCommentableAt, selectionRange, type ThreadTarget } from '@gonq/editor/model/newThread';
import { commentBody, ThreadDialog, type ThreadAction } from './ThreadDialog';
import { outlineOf } from '@gonq/editor/model/outline';
import { EditorActions, TableActions } from './EditorActions';
import { openExternal } from './platform/external';
import { replaceFromSource } from './platform/editorState';
import type { Host } from './host/boundary';
import { useFileLock } from './tabLock';
import { useGonqFile } from './useGonqFile';
import type { Draft } from './drafts';

interface Props {
  host: Host;
  fileId: string | null;
  filesUrl?: string;
  author?: string;
}

type PendingChange = { kind: 'leave' | 'reload' | 'replace'; run(): void };

const noop = () => {};

export default function App({ host, fileId, filesUrl = '/index.php/apps/files/', author = t('Nextcloud user') }: Props) {
  const editor = useRef<EditorHandle>(null);
  const [threadSession, setThreadSession] = useState<{ ref: ThreadRef } | { target: ThreadTarget; text: string } | null>(null);
  const selection = useRef<{ range: { from: number; to: number } | null; head: number }>({ range: null, head: 0 });
  const lock = useFileLock(fileId, host.lifecycle.acquireTabLock);
  const setEditorText = useCallback((text: string) => replaceFromSource(() => editor.current?.replaceText(text)), []);
  const doc = useGonqFile({ host, fileId, setEditorText, locked: !lock.held });
  const editorHost = useRef<HTMLDivElement>(null);
  useEditorAccessibility(editorHost, doc.phase.name === 'ready', !doc.canWrite);
  const threadTrigger = useRef<HTMLElement | null>(null);
  const name = doc.file?.name ?? t("Gonq");
  const [commentError, setCommentError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [raw, setRaw] = useState(false);
  const [table, setTable] = useState<TableTarget | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const outline = useMemo(() => (outlineOpen ? outlineOf(doc.text) : []), [outlineOpen, doc.text]);

  const changeDialog = useRef<HTMLDialogElement>(null);
  const changeCancel = useRef<HTMLButtonElement>(null);
  const [change, setChange] = useState<PendingChange | null>(null);
  const requestChange = (next: PendingChange) => {
    if (doc.saving) return;
    if (!doc.hasUnsavedChanges()) {
      next.run();
      return;
    }
    setChange(next);
  };
  useEffect(() => {
    if (!change) return;
    changeDialog.current?.showModal();
    changeCancel.current?.focus();
  }, [change]);
  const closeChange = () => {
    changeDialog.current?.close();
    setChange(null);
  };
  const filesLink = (
    <a className="nc-btn" href={filesUrl} onClick={(event) => {
      if (doc.phase.name !== 'ready' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!doc.hasUnsavedChanges()) return;
      event.preventDefault();
      requestChange({ kind: 'leave', run: () => window.location.assign(filesUrl) });
    }}>{t("Back to Files")}</a>
  );

  if (doc.phase.name === 'loading') return (
    <main className="nc-page">
      <header className="nc-bar">{filesLink}</header>
      <p className="nc-status" role="status">{t("Loading…")}</p>
    </main>
  );
  if (doc.phase.name === 'failed') {
    const draft = doc.orphanDraft;
    return (
      <main className="nc-page">
        <header className="nc-bar">{filesLink}</header>
        <div className="nc-banner nc-banner-error" role="alert">
          <p>{doc.phase.notice.message}</p>
          {draft && <p>{t("Your unsaved edits from {date} are still stored on this device.", { date: localDate(draft.savedAt) })}</p>}
          <div className="nc-actions">
            <button type="button" className="nc-btn" onClick={doc.reload}>{t("Try again")}</button>
            {draft && <button type="button" className="nc-btn" onClick={() => host.lifecycle.downloadText('gonq-draft.md', draft.text)}>{t("Download my draft")}</button>}
          </div>
        </div>
      </main>
    );
  }

  const readOnlyReason = !lock.held
    ? t("This file is open for editing in another browser tab, so Save is disabled here.")
    : !doc.canWrite && !doc.identityBlocked
      ? t("Read-only: you do not have permission to change this file, so Save is disabled.")
      : null;
  const ref = threadSession && 'ref' in threadSession ? threadSession.ref : null;
  const thread = ref ? parseCommentThreads(doc.text).filter((item) => item.id === ref.id)[ref.ordinal] : undefined;
  const addComment = (trigger: HTMLButtonElement) => {
    const { range, head } = selection.current;
    const target = range ? selectionRange(doc.text, range.from, range.to) : isCommentableAt(doc.text, head) ? head : null;
    if (target === null) {
      setCommentError(t("Place the cursor in a paragraph, heading or list item, or select text within one of those blocks."));
      return;
    }
    setCommentError(null);
    threadTrigger.current = trigger;
    setThreadSession({ target, text: doc.text });
  };
  const applyThreadAction = (action: ThreadAction) => {
    const view = editor.current;
    if (!view) throw new Error(t("The editor is unavailable."));
    if (action.kind === 'navigate') {
      if (!ref || !view.placeCaretAfterMarker(ref)) throw new Error(t("This thread has no marker."));
      return;
    }
    if (!doc.canWrite) throw new Error(t("This document is read-only."));
    if (action.kind === 'create') {
      if (!threadSession || !('target' in threadSession) || threadSession.text !== doc.text) {
        throw new Error(t("The document changed. Close this dialog and select the comment location again."));
      }
      view.createThread(threadSession.target, author, commentBody(action.body));
      return;
    }
    if (!ref || !thread) throw new Error(t("This thread is no longer available."));
    switch (action.kind) {
      case 'reply':
        view.setText(appendToThread(doc.text, ref, author, commentBody(action.body)), ref);
        break;
      case 'edit':
        view.setText(editThreadMessage(doc.text, ref, commentBody(action.body), action.index), ref);
        break;
      case 'status':
        view.setText(setThreadStatus(doc.text, ref, thread.status === 'resolved' ? 'open' : 'resolved'), ref);
        break;
      case 'delete':
        view.setText(deleteThread(doc.text, ref), parseCommentMarkers(doc.text).get(ref.id)?.[ref.ordinal]?.from);
        break;
    }
  };
  const draft = doc.draftOffer;
  const saveDisabled = !doc.canWrite || !doc.dirty || doc.saving || doc.saveUncertain;

  return (
    <main className="nc-page" onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !(event.target instanceof Element)) return;
      const dialog = event.target.closest<HTMLDialogElement>('dialog[open]');
      if (!dialog) return;
      // Nextcloud handles Escape at document level. Route it through the active dialog's cancel guard first.
      event.preventDefault();
      event.stopPropagation();
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    }}>
      <header className="nc-bar">
        {filesLink}
        <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => requestChange({ kind: 'leave', run: () => window.location.assign(filesUrl) })}>{t("Close editor")}</button>
        <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => requestChange({ kind: 'reload', run: doc.reload })}>{t("Reload")}</button>
        <h1 className="nc-title" title={doc.file?.path}>{name}</h1>
        <span className="nc-state" role="status">
          {doc.saving ? t("Saving…") : doc.saveUncertain ? t("Save unconfirmed") : doc.dirty ? t("Unsaved changes") : doc.savedAt ? t("Saved") : ''}
        </span>
        <button type="button" className="nc-btn" aria-expanded={outlineOpen} aria-controls={outlineOpen ? "gonq-outline" : undefined} onClick={() => setOutlineOpen((o) => !o)}>{t("Outline")}</button>
        <button type="button" className="nc-btn" onClick={() => host.lifecycle.downloadText(name, doc.fileText())}>{t("Download copy")}</button>
        <button type="button" className="nc-btn nc-btn-primary" disabled={saveDisabled} onClick={() => void doc.save()}>{t("Save")}</button>
      </header>

      <EditorActions editor={editor} readOnly={!doc.canWrite} raw={raw} onRawChange={setRaw} onAddComment={addComment} />
      {commentError && <p className="nc-banner nc-banner-error" role="alert">{commentError}</p>}
      {!raw && doc.canWrite && table && <TableActions editor={editor} target={table} />}

      {readOnlyReason && (
        <div className="nc-banner" role="status">
          <p>{readOnlyReason}</p>
          {!lock.held && <div className="nc-actions"><button type="button" className="nc-btn" onClick={lock.retry}>{t("Check again")}</button></div>}
        </div>
      )}
      {draft && (
        <DraftBanner
          draft={draft}
          canRestore={doc.canWrite}
          onDownload={() => host.lifecycle.downloadText(name, draft.text)}
          onRestore={() => requestChange({ kind: 'replace', run: doc.restoreDraft })}
          onDiscard={doc.discardDraft}
        />
      )}
      {doc.draftStoreFailed && (
        <div className="nc-banner nc-banner-error" role="alert">
          <p>{t("This browser would not store a local draft, so unsaved edits are not backed up. Save or download your copy soon.")}</p>
        </div>
      )}
      {linkError && (
        <div className="nc-banner nc-banner-error" role="alert">
          <p>{linkError}</p>
          <button type="button" className="nc-btn" onClick={() => setLinkError(null)}>{t("Dismiss")}</button>
        </div>
      )}
      {doc.notice && <NoticeBanner doc={doc} name={name} downloadText={host.lifecycle.downloadText} onTakeServerCopy={() => requestChange({ kind: 'replace', run: () => void doc.takeServerCopy() })} />}

      <div className="nc-body">
        {outlineOpen && (
          <nav id="gonq-outline" className="nc-outline" aria-label={t("Outline")}>
            {outline.length === 0 ? <p>{t("No headings.")}</p> : outline.map((h) => (
              <button key={h.from} type="button" className="nc-outline-item" style={{ paddingInlineStart: `${h.level}ch` }} onClick={() => editor.current?.reveal(h.from, true)}>{h.text}</button>
            ))}
          </nav>
        )}
        <div ref={editorHost} className="nc-editor" data-readonly={!doc.canWrite || undefined} onClickCapture={(event) => {
          if (!(event.target instanceof HTMLElement)) return;
          const marker = event.target.closest<HTMLElement>('.cm-thread-marker');
          if (marker) threadTrigger.current = marker;
          if (!(event.ctrlKey || event.metaKey)) return;
          const href = event.target.closest<HTMLElement>('.cm-link')?.dataset.href;
          if (href === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          void openExternal(href).then(
            () => setLinkError(null),
            (error: Error) => setLinkError(error.message),
          );
        }}>
          <MarkdownEditor
            ref={editor}
            tabId={1}
            tabIds={[1]}
            text={doc.initialText}
            raw={raw}
            readOnly={!doc.canWrite}
            resolveImage={host.images.resolve}
            docPath={doc.file?.path ?? null}
            onChange={(_id, change) => doc.onChange(change.text)}
            onSelection={(range, head) => { selection.current = { range, head }; }}
            onOpenThread={(id, ordinal) => {
              if (parseCommentThreads(doc.text).filter((item) => item.id === id)[ordinal]) {
                setThreadSession({ ref: { id, ordinal } });
              }
            }}
            onTable={setTable}
            onContextMenu={noop}
            nativeContextMenu
          />
        </div>
      </div>
      <dialog ref={changeDialog} className="nc-dialog" aria-labelledby="gonq-unsaved-title" onCancel={(event) => { event.preventDefault(); if (!doc.saving) closeChange(); }}>
        {change && (
          <>
            <h2 id="gonq-unsaved-title">{t("Unsaved changes")}</h2>
            <p>{change.kind === 'leave' ? t("Save your changes before leaving the editor?") :
              t("Discard the current edits from the editor before replacing this document?")}</p>
            <div className="nc-actions">
              {change.kind === 'leave' && (
                <button type="button" className="nc-btn nc-btn-primary" disabled={saveDisabled} onClick={async () => {
                  const confirmed = await doc.save();
                  closeChange();
                  if (confirmed && !doc.hasUnsavedChanges()) change.run();
                }}>{t("Save and leave")}</button>
              )}
              <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => {
                closeChange();
                if (change.kind !== 'replace') doc.discardChanges();
                change.run();
              }}>{change.kind === 'leave' ? t("Discard and leave") : t("Discard current edits")}</button>
              <button type="button" ref={changeCancel} className="nc-btn" disabled={doc.saving} onClick={closeChange}>{t("Cancel")}</button>
            </div>
          </>
        )}
      </dialog>
      {threadSession && <ThreadDialog thread={thread} author={author} canWrite={doc.canWrite && (!ref || !!thread)} onAction={applyThreadAction} onClose={(action) => {
        setThreadSession(null);
        const trigger = threadTrigger.current;
        requestAnimationFrame(() => {
          if (action !== 'navigate' && trigger?.isConnected) trigger.focus();
          else editor.current?.focus();
        });
      }} />}
    </main>
  );
}

function DraftBanner({ draft, canRestore, onDownload, onRestore, onDiscard }: { draft: Draft; canRestore: boolean; onDownload(): void; onRestore(): void; onDiscard(): void }) {
  return (
    <div className="nc-banner" role="alert">
      <p>{t("Unsaved edits from {date} were found on this device.", { date: localDate(draft.savedAt) })} {canRestore ? t("Restore them or discard them?") : t("You can download a copy while this file is read-only.")}</p>
      <div className="nc-actions">
        <button type="button" className="nc-btn nc-btn-primary" disabled={!canRestore} onClick={onRestore}>{t("Restore draft")}</button>
        {!canRestore && <button type="button" className="nc-btn" onClick={onDownload}>{t("Download my draft")}</button>}
        <button type="button" className="nc-btn" onClick={onDiscard}>{t("Discard draft")}</button>
      </div>
    </div>
  );
}

function NoticeBanner({ doc, name, downloadText, onTakeServerCopy }: { doc: ReturnType<typeof useGonqFile>; name: string; downloadText: Host['lifecycle']['downloadText']; onTakeServerCopy(): void }) {
  const n = doc.notice!;
  const keep = <p>{t("Nothing was lost: your text is still in the editor.")}</p>;
  const download = (
    <button type="button" className="nc-btn" onClick={() => downloadText(name, doc.fileText())}>{t("Download my text")}</button>
  );
  if (n.kind === 'conflict' && !doc.saveUncertain) {
    return (
      <div className="nc-banner nc-banner-error" role="alert">
        <p>{t("{message} Saving now would overwrite the other change.", { message: n.message })}</p>
        {keep}
        <div className="nc-actions">
          <button type="button" className="nc-btn" disabled={doc.saving || !doc.canWrite} onClick={() => void doc.overwrite()}>{t("Overwrite with my version")}</button>
          <button type="button" className="nc-btn" disabled={doc.saving} onClick={onTakeServerCopy}>{t("Load the server's version (keeps my text as a draft)")}</button>
          {download}
          <button type="button" className="nc-btn" onClick={doc.dismissNotice}>{t("Keep editing")}</button>
        </div>
      </div>
    );
  }
  const text: Record<typeof n.kind, string> = {
    conflict: t("The save could not be confirmed."),
    permission: t("Your permission to change this file was removed. Save is disabled."),
    gone: t("This file was moved or deleted, so it cannot be saved here. If it was renamed or moved, reopen it from Files at its new location."),
    identity: t("You are now signed in as a different Nextcloud user. Reload to continue as that user."),
    'signed-out': t("You are signed out of Nextcloud. Sign in again in another tab, then try again."),
    offline: t("Nextcloud could not be reached. Check your connection, then try again."),
    unavailable: t("The Nextcloud server is unavailable. Try again when it is back online."),
    failed: t("Saving failed."),
  };
  return (
    <div className="nc-banner nc-banner-error" role="alert">
      <p>{text[n.kind]}{n.kind !== 'identity' && ` ${n.message}`}</p>
      {keep}
      <div className="nc-actions">
        {download}
        {doc.saveUncertain && !doc.identityBlocked && (
          <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => void doc.checkSave()}>{t("Check save status")}</button>
        )}
        {!doc.saveUncertain && n.kind !== 'identity' && <button type="button" className="nc-btn" onClick={doc.dismissNotice}>{t("Dismiss")}</button>}
      </div>
    </div>
  );
}
