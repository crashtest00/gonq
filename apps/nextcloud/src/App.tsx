/** Nextcloud document page with guarded navigation, Save, draft recovery, editing controls, Markdown media and a shared outline. */
import { useCallback, useMemo, useRef, useState } from 'react';
import { MarkdownEditor, type EditorHandle } from '@gonq/editor/editor/MarkdownEditor';
import type { TableTarget } from '@gonq/editor/editor/tables';
import { parseCommentThreads, type CommentThread } from '@gonq/editor/comment-threads';
import { outlineOf } from '@gonq/editor/model/outline';
import { EditorActions, TableActions } from './EditorActions';
import { openExternal } from './platform/external';
import { replaceFromSource } from './platform/editorState';
import type { Host } from './host/boundary';
import { useFileLock } from './tabLock';
import { useNextcloudTheme } from './theme';
import { useGonqFile } from './useGonqFile';
import type { Draft } from './drafts';

interface Props {
  host: Host;
  fileId: string | null;
  filesUrl?: string;
}

type PendingChange = { kind: 'leave' | 'reload' | 'replace'; run(): void };

const noop = () => {};

export default function App({ host, fileId, filesUrl = '/index.php/apps/files/' }: Props) {
  useNextcloudTheme();
  const editor = useRef<EditorHandle>(null);
  const commentDialog = useRef<HTMLDialogElement>(null);
  const [thread, setThread] = useState<CommentThread | null>(null);
  const lock = useFileLock(fileId, host.lifecycle.acquireTabLock);
  const setEditorText = useCallback((text: string) => replaceFromSource(() => editor.current?.replaceText(text)), []);
  const doc = useGonqFile({ host, fileId, setEditorText, locked: !lock.held });
  const name = doc.file?.name ?? 'Gonq';
  const [linkError, setLinkError] = useState<string | null>(null);
  const [raw, setRaw] = useState(false);
  const [table, setTable] = useState<TableTarget | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const outline = useMemo(() => (outlineOpen ? outlineOf(doc.text) : []), [outlineOpen, doc.text]);

  const changeDialog = useRef<HTMLDialogElement>(null);
  const [change, setChange] = useState<PendingChange | null>(null);
  const requestChange = (next: PendingChange) => {
    if (doc.saving) return;
    if (!doc.hasUnsavedChanges()) {
      next.run();
      return;
    }
    setChange(next);
    changeDialog.current?.showModal();
  };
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
    }}>Back to Files</a>
  );

  if (doc.phase.name === 'loading') return (
    <main className="nc-page">
      <header className="nc-bar">{filesLink}</header>
      <p className="nc-status" role="status">Loading…</p>
    </main>
  );
  if (doc.phase.name === 'failed') {
    const draft = doc.orphanDraft;
    return (
      <main className="nc-page">
        <header className="nc-bar">{filesLink}</header>
        <div className="nc-banner nc-banner-error" role="alert">
          <p>{doc.phase.notice.message}</p>
          {draft && <p>Your unsaved edits from {new Date(draft.savedAt).toLocaleString()} are still stored on this device.</p>}
          <div className="nc-actions">
            <button type="button" className="nc-btn" onClick={doc.reload}>Try again</button>
            {draft && <button type="button" className="nc-btn" onClick={() => host.lifecycle.downloadText('gonq-draft.md', draft.text)}>Download my draft</button>}
          </div>
        </div>
      </main>
    );
  }

  const readOnlyReason = !lock.held
    ? 'This file is open for editing in another browser tab, so Save is disabled here.'
    : !doc.canWrite && !doc.identityBlocked
      ? 'Read-only: you do not have permission to change this file, so Save is disabled.'
      : null;
  const draft = doc.draftOffer;
  const saveDisabled = !doc.canWrite || !doc.dirty || doc.saving || doc.saveUncertain;

  return (
    <main className="nc-page">
      <header className="nc-bar">
        {filesLink}
        <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => requestChange({ kind: 'leave', run: () => window.location.assign(filesUrl) })}>Close editor</button>
        <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => requestChange({ kind: 'reload', run: doc.reload })}>Reload</button>
        <h1 className="nc-title" title={doc.file?.path}>{name}</h1>
        <span className="nc-state" role="status">
          {doc.saving ? 'Saving…' : doc.saveUncertain ? 'Save unconfirmed' : doc.dirty ? 'Unsaved changes' : doc.savedAt ? 'Saved' : ''}
        </span>
        <button type="button" className="nc-btn" aria-expanded={outlineOpen} aria-controls={outlineOpen ? "gonq-outline" : undefined} onClick={() => setOutlineOpen((o) => !o)}>Outline</button>
        <button type="button" className="nc-btn" onClick={() => host.lifecycle.downloadText(name, doc.fileText())}>Download copy</button>
        <button type="button" className="nc-btn nc-btn-primary" disabled={saveDisabled} onClick={() => void doc.save()}>Save</button>
      </header>

      <EditorActions editor={editor} readOnly={!doc.canWrite} raw={raw} onRawChange={setRaw} />
      {!raw && doc.canWrite && table && <TableActions editor={editor} target={table} />}

      {readOnlyReason && (
        <div className="nc-banner" role="status">
          <p>{readOnlyReason}</p>
          {!lock.held && <div className="nc-actions"><button type="button" className="nc-btn" onClick={lock.retry}>Check again</button></div>}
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
          <p>This browser would not store a local draft, so unsaved edits are not backed up. Save or download your copy soon.</p>
        </div>
      )}
      {linkError && (
        <div className="nc-banner nc-banner-error" role="alert">
          <p>{linkError}</p>
          <button type="button" className="nc-btn" onClick={() => setLinkError(null)}>Dismiss</button>
        </div>
      )}
      {doc.notice && <NoticeBanner doc={doc} name={name} downloadText={host.lifecycle.downloadText} onTakeServerCopy={() => requestChange({ kind: 'replace', run: () => void doc.takeServerCopy() })} />}

      <div className="nc-body">
        {outlineOpen && (
          <nav id="gonq-outline" className="nc-outline" aria-label="Outline">
            {outline.length === 0 ? <p>No headings.</p> : outline.map((h) => (
              <button key={h.from} type="button" className="nc-outline-item" style={{ paddingLeft: `${h.level}ch` }} onClick={() => editor.current?.reveal(h.from, true)}>{h.text}</button>
            ))}
          </nav>
        )}
        <div className="nc-editor" data-readonly={!doc.canWrite || undefined} onClickCapture={(event) => {
          if (!(event.ctrlKey || event.metaKey) || !(event.target instanceof HTMLElement)) return;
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
            onSelection={noop}
            onOpenThread={(id, ordinal) => {
              const selected = parseCommentThreads(doc.text).filter((item) => item.id === id)[ordinal];
              if (selected) {
                setThread(selected);
                commentDialog.current?.showModal();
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
            <h2 id="gonq-unsaved-title">Unsaved changes</h2>
            <p>{change.kind === 'leave' ? 'Save your changes before leaving the editor?' :
              'Discard the current edits from the editor before replacing this document?'}</p>
            <div className="nc-actions">
              {change.kind === 'leave' && (
                <button type="button" className="nc-btn nc-btn-primary" disabled={saveDisabled} onClick={async () => {
                  const confirmed = await doc.save();
                  closeChange();
                  if (confirmed && !doc.hasUnsavedChanges()) change.run();
                }}>Save and leave</button>
              )}
              <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => {
                closeChange();
                if (change.kind !== 'replace') doc.discardChanges();
                change.run();
              }}>{change.kind === 'leave' ? 'Discard and leave' : 'Discard current edits'}</button>
              <button type="button" className="nc-btn" autoFocus disabled={doc.saving} onClick={closeChange}>Cancel</button>
            </div>
          </>
        )}
      </dialog>
      <dialog ref={commentDialog} className="nc-dialog" aria-labelledby="gonq-comment-title">
        <h2 id="gonq-comment-title">Comment thread</h2>
        {thread?.anchor && <blockquote>{thread.anchor}</blockquote>}
        {thread?.messages.map(({ author, timestamp, body }, index) => (
          <article key={index} className="nc-comment">
            <strong>{author}</strong> <time dateTime={timestamp}>{new Date(timestamp).toLocaleString()}</time>
            <p>{body}</p>
          </article>
        ))}
        <form method="dialog"><button type="submit" className="nc-btn">Close</button></form>
      </dialog>
    </main>
  );
}

function DraftBanner({ draft, canRestore, onDownload, onRestore, onDiscard }: { draft: Draft; canRestore: boolean; onDownload(): void; onRestore(): void; onDiscard(): void }) {
  return (
    <div className="nc-banner" role="alert">
      <p>Unsaved edits from {new Date(draft.savedAt).toLocaleString()} were found on this device. {canRestore ? 'Restore them or discard them?' : 'You can download a copy while this file is read-only.'}</p>
      <div className="nc-actions">
        <button type="button" className="nc-btn nc-btn-primary" disabled={!canRestore} onClick={onRestore}>Restore draft</button>
        {!canRestore && <button type="button" className="nc-btn" onClick={onDownload}>Download my draft</button>}
        <button type="button" className="nc-btn" onClick={onDiscard}>Discard draft</button>
      </div>
    </div>
  );
}

function NoticeBanner({ doc, name, downloadText, onTakeServerCopy }: { doc: ReturnType<typeof useGonqFile>; name: string; downloadText: Host['lifecycle']['downloadText']; onTakeServerCopy(): void }) {
  const n = doc.notice!;
  const keep = <p>Nothing was lost: your text is still in the editor.</p>;
  const download = (
    <button type="button" className="nc-btn" onClick={() => downloadText(name, doc.fileText())}>Download my text</button>
  );
  if (n.kind === 'conflict' && !doc.saveUncertain) {
    return (
      <div className="nc-banner nc-banner-error" role="alert">
        <p>{n.message} Saving now would overwrite the other change.</p>
        {keep}
        <div className="nc-actions">
          <button type="button" className="nc-btn" disabled={doc.saving || !doc.canWrite} onClick={() => void doc.overwrite()}>Overwrite with my version</button>
          <button type="button" className="nc-btn" disabled={doc.saving} onClick={onTakeServerCopy}>Load the server's version (keeps my text as a draft)</button>
          {download}
          <button type="button" className="nc-btn" onClick={doc.dismissNotice}>Keep editing</button>
        </div>
      </div>
    );
  }
  const text: Record<typeof n.kind, string> = {
    conflict: 'The save could not be confirmed.',
    permission: 'Your permission to change this file was removed. Save is disabled.',
    gone: 'This file was moved or deleted, so it cannot be saved here. If it was renamed or moved, reopen it from Files at its new location.',
    identity: 'You are now signed in as a different Nextcloud user. Reload to continue as that user.',
    'signed-out': 'You are signed out of Nextcloud. Sign in again in another tab, then try again.',
    offline: 'Nextcloud could not be reached. Check your connection, then try again.',
    unavailable: 'The Nextcloud server is unavailable. Try again when it is back online.',
    failed: 'Saving failed.',
  };
  return (
    <div className="nc-banner nc-banner-error" role="alert">
      <p>{text[n.kind]}{n.kind !== 'identity' && ` ${n.message}`}</p>
      {keep}
      <div className="nc-actions">
        {download}
        {doc.saveUncertain && !doc.identityBlocked && (
          <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => void doc.checkSave()}>Check save status</button>
        )}
        {!doc.saveUncertain && n.kind !== 'identity' && <button type="button" className="nc-btn" onClick={doc.dismissNotice}>Dismiss</button>}
      </div>
    </div>
  );
}
