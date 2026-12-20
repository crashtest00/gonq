/** Nextcloud modal for inspecting, creating and editing embedded document threads. */
import { useEffect, useRef, useState } from 'react';
import { createCommentThread, parseCommentThreads, serializeCommentThread, type CommentThread } from '@gonq/editor/comment-threads';

export type ThreadAction =
  | { kind: 'create' | 'reply'; body: string }
  | { kind: 'edit'; index: number; body: string }
  | { kind: 'status' | 'delete' | 'navigate' };

export function commentBody(input: string): string {
  const body = input.replace(/\r\n?/g, '\n').trim();
  if (!body) throw new Error('Enter a comment.');
  const [thread] = parseCommentThreads(serializeCommentThread(createCommentThread('User', body)));
  if (thread?.messages.length !== 1 || thread.messages[0].body !== body) {
    throw new Error('This text contains a line reserved by the document comment format. Rephrase that line.');
  }
  return body;
}

export function ThreadDialog({ thread, canWrite, author, onClose, onAction }: {
  thread?: CommentThread;
  canWrite: boolean;
  author: string;
  onClose(): void;
  onAction(action: ThreadAction): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<'delete' | number | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => { if (edit !== null) input.current?.focus(); }, [edit]);

  useEffect(() => {
    if (pending === null) return;
    confirmation.current?.showModal();
    cancel.current?.focus();
  }, [pending]);

  const editMessage = (index: number) => {
    const message = thread?.messages[index];
    if (!message) return;
    setEdit(index);
    setBody(message.body);
    setError('');
    input.current?.focus();
  };
  const dismissConfirmation = () => {
    confirmation.current?.close();
    setPending(null);
  };
  const close = () => {
    dialog.current?.close();
    onClose();
  };
  const run = (action: ThreadAction) => {
    try {
      onAction(action);
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The comment could not be changed.');
    }
  };

  return (
    <>
      <dialog ref={dialog} className="nc-dialog" aria-labelledby="gonq-comment-title" onCancel={(event) => {
        event.preventDefault();
        close();
      }}>
        <h2 id="gonq-comment-title">{thread ? 'Comment thread' : 'Add comment'}</h2>
        <p>Comments are stored in this document.</p>
        {thread && <p>Status: {thread.status === 'resolved' ? 'Resolved' : 'Open'}</p>}
        {thread?.anchor && <blockquote>{thread.anchor}</blockquote>}
        {thread?.messages.map(({ author: messageAuthor, timestamp, body }, index) => (
          <article key={index} className="nc-comment">
            <strong>{messageAuthor}</strong> <time dateTime={timestamp}>{new Date(timestamp).toLocaleString()}</time>
            <p>{body}</p>
            {canWrite && <button type="button" className="nc-btn" aria-label={`Edit message ${index + 1}`} onClick={() => {
              if (messageAuthor === author) editMessage(index);
              else setPending(index);
            }}>Edit</button>}
          </article>
        ))}
        {canWrite && <form className="nc-thread-form" onSubmit={(event) => {
          event.preventDefault();
          run(edit === null ? { kind: thread ? 'reply' : 'create', body } : { kind: 'edit', index: edit, body });
        }}>
          <label className="nc-url">
            {edit !== null ? 'Edit comment' : thread ? 'Reply' : 'Comment'}
            <textarea ref={input} rows={4} value={body} onChange={(event) => setBody(event.target.value)} />
          </label>
          <div className="nc-actions">
            <button type="submit" className="nc-btn nc-btn-primary" disabled={!body.trim()}>
              {edit !== null ? 'Save message' : thread ? 'Post reply' : 'Add comment'}
            </button>
            {edit !== null && <button type="button" className="nc-btn" onClick={() => {
              setEdit(null);
              setBody('');
              setError('');
              input.current?.focus();
            }}>Cancel edit</button>}
          </div>
        </form>}
        {error && <p role="alert">{error}</p>}
        <div className="nc-actions">
          {thread && <button type="button" className="nc-btn" onClick={() => run({ kind: 'navigate' })}>Go to marker</button>}
          {thread && canWrite && <>
            <button type="button" className="nc-btn" onClick={() => run({ kind: 'status' })}>{thread.status === 'resolved' ? 'Reopen' : 'Resolve'}</button>
            <button type="button" className="nc-btn nc-btn-danger" onClick={() => setPending('delete')}>Delete thread</button>
          </>}
          <button type="button" className="nc-btn" onClick={close}>Close</button>
        </div>
      </dialog>
      <dialog ref={confirmation} className="nc-dialog" role="alertdialog" aria-labelledby="gonq-confirm-title" aria-describedby="gonq-confirm-description" onCancel={(event) => {
        event.preventDefault();
        dismissConfirmation();
      }}>
        <h2 id="gonq-confirm-title">{pending === 'delete' ? 'Delete thread?' : 'Edit another author’s message?'}</h2>
        <p id="gonq-confirm-description">{pending === 'delete'
          ? 'This removes the marker and every message in the thread from the document.'
          : <>This changes the text of a message labeled <strong>{pending !== null && thread?.messages[pending]?.author}</strong>.</>}</p>
        <div className="nc-actions">
          <button ref={cancel} type="button" className="nc-btn" onClick={dismissConfirmation}>Cancel</button>
          <button type="button" className={pending === 'delete' ? 'nc-btn nc-btn-danger' : 'nc-btn nc-btn-primary'} disabled={!canWrite} onClick={() => {
            dismissConfirmation();
            if (pending === 'delete') run({ kind: 'delete' });
            else if (pending !== null) editMessage(pending);
          }}>{pending === 'delete' ? 'Delete thread' : 'Edit message'}</button>
        </div>
      </dialog>
    </>
  );
}
