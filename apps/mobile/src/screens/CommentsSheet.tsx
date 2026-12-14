/**
 * <CommentsSheet/> (with Previous/Next thread buttons, marker order, in the list and thread views) and <CommentsButton/>: the mobile counterpart of CommentsSidebar.tsx. The sheet ("Comments") is docked
 * below the editor, not laid over it, so the editor shrinks above it and the open thread's anchor stays visible (the
 * editor screen reveals it). The list has one row per thread with its own Open/Resolved badge, "No comments yet." when
 * empty and the "Add comment" action (it runs the same Add Comment command as Alt+M; the draft box "New comment" replaces the
 * list while a draft is open, Submit/Cancel); the thread view shows the messages, a per-message Edit (every message; another author's asks first in an alertdialog sheet), Delete thread
 * (confirmed first), Reply (Ctrl/Cmd+Enter saves, same rules as desktop through controllers/commentBox), Resolve/Reopen and
 * Back (the sheet header button in Close's place, which returns to the list; Android Back does the same; the list keeps Close). The draft and edit views hide the sheet's header Close and take the Android Back key as their Cancel. Reply, status, edit and delete go through controllers/threadEdits, the same functions desktop uses, into the
 * document via the editor handle; failures go to the global banner. CommentsButton is the top-bar Comments button (outside the command registry).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { parseCommentMarkers } from '@gonq/editor/comment-threads';
import { SAVE_KEYS, SAVE_TIP, saveKeyProps, useOnce } from '@gonq/editor/controllers/commentBox';
import { deleteText, editText, replyText, statusText } from '@gonq/editor/controllers/threadEdits';
import { listThreads, openThreadsByMarker, preview, stepThreadKey, relativeTime, type ThreadItem } from '@gonq/editor/model/threads';
import { DEFAULT_AUTHOR, getAuthorName } from '@gonq/editor/platform/settings';
import { BottomSheet } from '../shell/BottomSheet';
import { useBackHandler } from '../shell/back';
import { useCommandHost } from '../shell/commandContext';
import { useComments, type CommentDraft } from '../shell/comments';
import { useDocuments } from '../shell/documents';
import { useNotices } from '../shell/notices';

function Badge({ status }: { status: 'open' | 'resolved' }) {
  return (
    <span className="m-badge" data-status={status}>
      {status === 'open' ? 'Open' : 'Resolved'}
    </span>
  );
}

type Step = 'next' | 'previous';

/** Previous/Next thread buttons: always rendered, disabled when no thread is open. */
function StepBar({ canStep, onStep }: { canStep: boolean; onStep(direction: Step): void }) {
  return (
    <div className="m-step-bar">
      <button type="button" className="m-tap m-outline" disabled={!canStep} aria-label="Previous thread" title="Previous open thread" onClick={() => onStep('previous')}>
        ‹ Previous
      </button>
      <button type="button" className="m-tap m-outline" disabled={!canStep} aria-label="Next thread" title="Next open thread" onClick={() => onStep('next')}>
        Next ›
      </button>
    </div>
  );
}

function ThreadList({ threads, onOpen, canStep, onStep }: { threads: ThreadItem[]; onOpen(key: string): void; canStep: boolean; onStep(direction: Step): void }) {
  const { ctx } = useCommandHost();
  return (
    <>
      <button type="button" className="m-tap m-tap-primary m-block" disabled={!ctx.canAddComment} onClick={() => ctx.addComment()}>
        Add comment
      </button>
      <StepBar canStep={canStep} onStep={onStep} />
      {threads.length === 0 ? (
        <p className="m-comments-empty">No comments yet.</p>
      ) : (
        <ul className="m-thread-list">
          {threads.map(({ key, thread }) => (
            <li key={key}>
              <button type="button" className="m-tap m-thread-row" onClick={() => onOpen(key)}>
                <span className="m-thread-meta">
                  <Badge status={thread.status} />
                  <span>{thread.messages[0] ? relativeTime(thread.messages[0].timestamp) : ''}</span>
                </span>
                {thread.anchor !== undefined && <blockquote>{thread.anchor}</blockquote>}
                <span>{thread.messages[0] ? preview(thread.messages[0].body) : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ReplyBox({ status, onReply, onToggleStatus }: { status: 'open' | 'resolved'; onReply(body: string): void; onToggleStatus(): void }) {
  const [body, setBody] = useState('');
  const send = useOnce(body, () => {
    onReply(body);
    setBody('');
  });
  return (
    <div className="m-reply">
      <textarea
        aria-label="Reply"
        {...saveKeyProps('Reply', send)}
        placeholder="Reply…"
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <button type="button" className="m-tap m-tap-primary m-block" onClick={send} title={`Reply (${SAVE_TIP})`} aria-keyshortcuts={SAVE_KEYS}>
        Reply
      </button>
      <button type="button" className="m-tap m-block m-outline" onClick={onToggleStatus}>
        {status === 'open' ? 'Resolve' : 'Reopen'}
      </button>
    </div>
  );
}

function EditBox({ initial, onCancel, onSave }: { initial: string; onCancel(): void; onSave(body: string): void }) {
  const [body, setBody] = useState(initial);
  const save = useOnce(body, () => onSave(body));
  useBackHandler(true, onCancel);
  return (
    <div className="m-reply">
      <textarea aria-label="Edit comment" {...saveKeyProps('Save', save)} rows={4} autoFocus value={body} onChange={(e) => setBody(e.target.value)} />
      <button type="button" className="m-tap m-tap-primary m-block" onClick={save} title={`Save (${SAVE_TIP})`} aria-keyshortcuts={SAVE_KEYS}>
        Save
      </button>
      <button type="button" className="m-tap m-block m-outline" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

function DeleteSheet({ item, onChoose }: { item: ThreadItem; onChoose(confirmed: boolean): void }) {
  const { thread } = item;
  useBackHandler(true, () => onChoose(false));
  const cancel = useRef<HTMLButtonElement>(null);
  // Cancel is the safe default for a destructive action.
  useEffect(() => cancel.current?.focus(), []);
  const label = thread.anchor !== undefined && thread.anchor !== '' ? `\u201c${preview(thread.anchor)}\u201d` : thread.messages[0] ? `\u201c${preview(thread.messages[0].body)}\u201d` : 'this thread';
  return (
    <>
      <div className="m-scrim" data-testid="choice-scrim" onClick={() => onChoose(false)} />
      <section className="m-sheet m-choice" role="alertdialog" aria-modal="true" aria-labelledby="delete-thread-title" aria-describedby="delete-thread-body">
        <h2 id="delete-thread-title" className="m-choice-title">
          Delete thread {label}?
        </h2>
        <p id="delete-thread-body" className="m-choice-body">
          The whole thread, including its replies, is removed from the document.
        </p>
        <button type="button" ref={cancel} className="m-tap m-block m-outline" onClick={() => onChoose(false)}>
          Cancel
        </button>
        <button type="button" className="m-tap m-block m-destructive" onClick={() => onChoose(true)}>
          Delete
        </button>
      </section>
    </>
  );
}

function EditOtherSheet({ author, onChoose }: { author: string; onChoose(confirmed: boolean): void }) {
  useBackHandler(true, () => onChoose(false));
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  return (
    <>
      <div className="m-scrim" data-testid="choice-scrim" onClick={() => onChoose(false)} />
      <section className="m-sheet m-choice" role="alertdialog" aria-modal="true" aria-labelledby="edit-other-title" aria-describedby="edit-other-body">
        <h2 id="edit-other-title" className="m-choice-title">
          Edit {author}’s message?
        </h2>
        <p id="edit-other-body" className="m-choice-body">
          This message was written by {author}, not by you. Change it only if you mean to change someone else’s text.
        </p>
        <button type="button" ref={cancel} className="m-tap m-block m-outline" onClick={() => onChoose(false)}>
          Cancel
        </button>
        <button type="button" className="m-tap m-block m-outline" onClick={() => onChoose(true)}>
          Edit message
        </button>
      </section>
    </>
  );
}

function Draft({ anchor, onCancel, onSubmit }: { anchor?: string; onCancel(): void; onSubmit(body: string): void }) {
  const [body, setBody] = useState('');
  const submit = useOnce(body, () => onSubmit(body));
  useBackHandler(true, onCancel);
  return (
    <div className="m-thread">
      <span className="m-draft-title">New comment</span>
      {anchor !== undefined && <blockquote>{`On: '${anchor}'`}</blockquote>}
      <div className="m-reply">
        <textarea aria-label="Comment" {...saveKeyProps('Submit', submit)} placeholder="Write a comment…" rows={4} autoFocus value={body} onChange={(e) => setBody(e.target.value)} />
        <button type="button" className="m-tap m-tap-primary m-block" onClick={submit} title={`Submit (${SAVE_TIP})`} aria-keyshortcuts={SAVE_KEYS}>
          Submit
        </button>
        <button type="button" className="m-tap m-block m-outline" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function SingleThread({
  item,
  onReply,
  onSetStatus,
  onEdit,
  onDelete,
  editing,
  setEditing,
  authorName,
  canStep,
  onStep,
}: {
  canStep: boolean;
  onStep(direction: Step): void;
  editing: number | null;
  setEditing(editing: number | null): void;
  authorName: string;
  item: ThreadItem;
  onReply(body: string): void;
  onSetStatus(status: 'open' | 'resolved'): void;
  onEdit(messageIndex: number, body: string): void;
  onDelete(): void;
}) {
  const { thread } = item;
  const [confirming, setConfirming] = useState(false);
  const [asking, setAsking] = useState<number | null>(null);
  return (
    <div className="m-thread">
      <StepBar canStep={canStep} onStep={onStep} />
      <div className="m-thread-meta">
        <Badge status={thread.status} />
        <span>{thread.messages[0] ? relativeTime(thread.messages[0].timestamp) : ''}</span>
        <span className="m-thread-actions">
          <button type="button" className="m-tap m-outline" aria-label="Delete thread" onClick={() => setConfirming(true)}>
            🗑
          </button>
        </span>
      </div>
      {thread.anchor !== undefined && <blockquote>{thread.anchor}</blockquote>}
      <ol className="m-messages">
        {thread.messages.map((m, i) => (
          <li key={i}>
            <div className="m-message-head">
              <span>{m.author}</span> · <span title={m.timestamp}>{relativeTime(m.timestamp)}</span>
              <button
                type="button"
                className="m-tap m-outline"
                aria-label={`Edit message ${i + 1}`}
                disabled={editing !== null}
                onClick={() => (m.author === authorName ? setEditing(i) : setAsking(i))}
              >
                ✎
              </button>
            </div>
            {editing === i ? (
              <EditBox
                initial={m.body}
                onCancel={() => setEditing(null)}
                onSave={(b) => {
                  onEdit(i, b);
                  setEditing(null);
                }}
              />
            ) : (
              <div className="m-message-body">{m.body}</div>
            )}
          </li>
        ))}
      </ol>
      {editing === null && (
        <ReplyBox key={item.key} status={thread.status} onReply={onReply} onToggleStatus={() => onSetStatus(thread.status === 'open' ? 'resolved' : 'open')} />
      )}
      {asking !== null && thread.messages[asking] && (
        <EditOtherSheet
          author={thread.messages[asking].author}
          onChoose={(ok) => {
            const i = asking;
            setAsking(null);
            if (ok) setEditing(i);
          }}
        />
      )}
      {confirming && (
        <DeleteSheet
          item={item}
          onChoose={(ok) => {
            setConfirming(false);
            if (ok) onDelete();
          }}
        />
      )}
    </div>
  );
}

export function CommentsSheet() {
  const { open, selectedKey, draft, openThread, showList, close, cancelDraft } = useComments();
  const { session } = useDocuments();
  const { editor } = useCommandHost();
  const { setError } = useNotices();
  const [author, setAuthor] = useState(DEFAULT_AUTHOR);
  const text = session.text;
  const threads = useMemo(() => (open ? listThreads(text) : []), [open, text]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void getAuthorName().then((n) => live && setAuthor(n));
    return () => {
      live = false;
    };
  }, [open]);
  const [editing, setEditing] = useState<number | null>(null);
  // Another thread (or the list) is never shown mid-edit.
  useEffect(() => setEditing(null), [selectedKey, draft]);
  const canStep = useMemo(() => open && openThreadsByMarker(text).length > 0, [open, text]);
  const step = (direction: Step) => {
    const key = stepThreadKey(text, selectedKey, direction);
    if (key !== null) openThread(key);
  };
  const selected = selectedKey === null ? undefined : threads.find((t) => t.key === selectedKey);
  const inThread = draft === null && selected !== undefined;

  const edit = (make: (item: ThreadItem) => string, removes = false) => {
    if (selected === undefined) return false;
    try {
      // The caret follows the thread's marker; a deleted thread's caret goes where its marker was.
      const ref = { id: selected.thread.id, ordinal: selected.ordinal };
      const at = removes ? parseCommentMarkers(text).get(ref.id)?.[ref.ordinal]?.from : undefined;
      editor.current?.setText(make(selected), at ?? ref);
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  };

  const submitDraft = (d: CommentDraft, body: string) => {
    if (body.trim() === '') return;
    if (d.text !== text) {
      cancelDraft();
      return setError('The document changed while you were writing; start the comment again.');
    }
    try {
      if (editor.current === null) throw new Error('No document is open.');
      const before = new Set(listThreads(text).map((t) => t.thread.id));
      const next = editor.current.createThread(d.target, author, body.trim());
      const created = listThreads(next).find((t) => !before.has(t.thread.id));
      setError(null);
      cancelDraft();
      if (created) openThread(created.key);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <BottomSheet
      open={open}
      title="Comments"
      onClose={inThread ? showList : close}
      closeLabel={inThread ? 'Back' : 'Close'}
      docked hideClose={draft !== null || (selected !== undefined && editing !== null)}
    >
      {draft !== null ? (
        <Draft anchor={draft.anchor} onCancel={cancelDraft} onSubmit={(b) => submitDraft(draft, b)} />
      ) : selected !== undefined ? (
        <SingleThread
          item={selected}
          editing={editing}
          canStep={canStep}
          onStep={step}
          setEditing={setEditing}
          authorName={author}
          onReply={(body) => body.trim() !== '' && edit((i) => replyText(text, i, author, body))}
          onSetStatus={(status) => edit((i) => statusText(text, i, status))}
          onEdit={(index, body) => body.trim() !== '' && edit((i) => editText(text, i, index, body))}
          onDelete={() => {
            if (edit((i) => deleteText(text, i), true)) showList();
          }}
        />
      ) : (
        <ThreadList threads={threads} onOpen={openThread} canStep={canStep} onStep={step} />
      )}
    </BottomSheet>
  );
}

/** The top-bar Comments button: opens the thread list (closes the sheet when it is open) and shows its on/off state (`data-active`, filled like the Raw switch's active segment, beside aria-expanded). Not a registry command. */
export function CommentsButton() {
  const { open, toggle } = useComments();
  return (
    <button type="button" className="m-tap m-comments-btn" aria-label="Comments" aria-haspopup="dialog" aria-expanded={open} data-active={open} onClick={toggle}>
      💬
    </button>
  );
}
