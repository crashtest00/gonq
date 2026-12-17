/**
 * The Nextcloud page: a header with the file name, an explicit Save button and its state, banners for draft recovery, read-only access,
 * the other-tab guard and every save failure (with its choices), and the shared MarkdownEditor on the text. Controls are never hidden:
 * Save stays visible and says why it is disabled. An Outline toggle lists the headings (shared outlineOf) and jumps the editor to one. Exports App({api, userId, fileId}).
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { MarkdownEditor, type EditorHandle } from '@gonq/editor/editor/MarkdownEditor';
import { outlineOf } from '@gonq/editor/model/outline';
import type { Api } from './api';
import { useFileLock } from './tabLock';
import { useNextcloudTheme } from './theme';
import { useGonqFile } from './useGonqFile';
import type { Draft } from './drafts';

interface Props {
  api: Api;
  userId: string;
  fileId: string | null;
}

/** Offers `text` as a download so the user can always keep it, whatever state the server is in. */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const noop = () => {};

export default function App({ api, userId, fileId }: Props) {
  useNextcloudTheme();
  const editor = useRef<EditorHandle>(null);
  const lock = useFileLock(fileId);
  const setEditorText = useCallback((t: string) => editor.current?.replaceText(t), []);
  const doc = useGonqFile({ api, userId, fileId, setEditorText, locked: !lock.held });
  const name = doc.file?.name ?? 'Gonq';
  const [outlineOpen, setOutlineOpen] = useState(false);
  const outline = useMemo(() => (outlineOpen ? outlineOf(doc.text) : []), [outlineOpen, doc.text]);

  if (doc.phase.name === 'loading') return <p className="nc-status" role="status">Loading…</p>;
  if (doc.phase.name === 'failed') {
    const draft = doc.orphanDraft;
    return (
      <main className="nc-page">
        <div className="nc-banner nc-banner-error" role="alert">
          <p>{doc.phase.error.message}</p>
          {draft && <p>Your unsaved edits from {new Date(draft.savedAt).toLocaleString()} are still stored on this device.</p>}
          <div className="nc-actions">
            <button type="button" className="nc-btn" onClick={doc.reload}>Try again</button>
            {draft && <button type="button" className="nc-btn" onClick={() => downloadText('gonq-draft.md', draft.text)}>Download my draft</button>}
          </div>
        </div>
      </main>
    );
  }

  const readOnlyReason = !lock.held
    ? 'This file is open for editing in another browser tab, so Save is disabled here.'
    : !doc.canWrite
      ? 'Read-only: you do not have permission to change this file, so Save is disabled.'
      : null;
  const saveDisabled = !doc.canWrite || !doc.dirty || doc.saving;

  return (
    <main className="nc-page">
      <header className="nc-bar">
        <h1 className="nc-title" title={doc.file?.path}>{name}</h1>
        <span className="nc-state" role="status">
          {doc.saving ? 'Saving…' : doc.dirty ? 'Unsaved changes' : doc.savedAt ? 'Saved' : ''}
        </span>
        <button type="button" className="nc-btn" aria-pressed={outlineOpen} onClick={() => setOutlineOpen((o) => !o)}>Outline</button>
        <button type="button" className="nc-btn" onClick={() => downloadText(name, doc.text)}>Download copy</button>
        <button type="button" className="nc-btn nc-btn-primary" disabled={saveDisabled} onClick={() => void doc.save()}>Save</button>
      </header>

      {readOnlyReason && (
        <div className="nc-banner" role="status">
          <p>{readOnlyReason}</p>
          {!lock.held && <div className="nc-actions"><button type="button" className="nc-btn" onClick={lock.retry}>Check again</button></div>}
        </div>
      )}
      {doc.draftOffer && <DraftBanner draft={doc.draftOffer} onRestore={doc.restoreDraft} onDiscard={doc.discardDraft} />}
      {doc.draftStoreFailed && (
        <div className="nc-banner nc-banner-error" role="alert">
          <p>This browser would not store a local draft, so unsaved edits are not backed up. Save or download your copy soon.</p>
        </div>
      )}
      {doc.notice && <NoticeBanner doc={doc} name={name} />}

      <div className="nc-body">
      {outlineOpen && (
        <nav className="nc-outline" aria-label="Outline">
          {outline.length === 0 ? <p>No headings.</p> : outline.map((h) => (
            <button key={h.from} type="button" className="nc-outline-item" style={{ paddingLeft: `${h.level}ch` }} onClick={() => editor.current?.reveal(h.from, true)}>{h.text}</button>
          ))}
        </nav>
      )}
      <div className="nc-editor">
        <MarkdownEditor
          ref={editor}
          tabId={1}
          tabIds={[1]}
          text={doc.initialText}
          raw={false}
          readOnly={!doc.canWrite}
          docPath={doc.file?.path ?? null}
          onChange={(_id, change) => doc.onChange(change.text)}
          onSelection={noop}
          onOpenThread={noop}
          onTable={noop}
          onContextMenu={noop}
          nativeContextMenu
        />
      </div>
      </div>
    </main>
  );
}

function DraftBanner({ draft, onRestore, onDiscard }: { draft: Draft; onRestore(): void; onDiscard(): void }) {
  return (
    <div className="nc-banner" role="alert">
      <p>Unsaved edits from {new Date(draft.savedAt).toLocaleString()} were found on this device. Restore them or discard them?</p>
      <div className="nc-actions">
        <button type="button" className="nc-btn nc-btn-primary" onClick={onRestore}>Restore draft</button>
        <button type="button" className="nc-btn" onClick={onDiscard}>Discard draft</button>
      </div>
    </div>
  );
}

function NoticeBanner({ doc, name }: { doc: ReturnType<typeof useGonqFile>; name: string }) {
  const n = doc.notice!;
  const keep = <p>Nothing was lost: your text is still in the editor and kept as a draft on this device.</p>;
  const download = (
    <button type="button" className="nc-btn" onClick={() => downloadText(name, doc.text)}>Download my text</button>
  );
  if (n.kind === 'conflict') {
    return (
      <div className="nc-banner nc-banner-error" role="alert">
        <p>{n.message} Saving now would overwrite the other change.</p>
        {keep}
        <div className="nc-actions">
          <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => void doc.overwrite()}>Overwrite with my version</button>
          <button type="button" className="nc-btn" disabled={doc.saving} onClick={() => void doc.takeServerCopy()}>Load the server's version (keeps my text as a draft)</button>
          {download}
          <button type="button" className="nc-btn" onClick={doc.dismissNotice}>Keep editing</button>
        </div>
      </div>
    );
  }
  const text: Record<typeof n.kind, string> = {
    permission: 'Your permission to change this file was removed. Save is disabled.',
    gone: 'This file was moved or deleted, so it cannot be saved here.',
    identity: 'You are now signed in as a different Nextcloud user. Reload to continue as that user; nothing was saved.',
    'signed-out': 'You are signed out of Nextcloud. Sign in again in another tab, then press Save.',
    failed: 'Saving failed.',
  };
  return (
    <div className="nc-banner nc-banner-error" role="alert">
      <p>{text[n.kind]} {n.message}</p>
      {keep}
      <div className="nc-actions">
        {download}
        <button type="button" className="nc-btn" onClick={doc.dismissNotice}>Dismiss</button>
      </div>
    </div>
  );
}
